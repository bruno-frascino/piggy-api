import { prisma } from './prisma.js'
import { lockOwnedTradingAccount } from './account-lock.js'
import { AccountingDecimal } from './accounting-values.js'
import { sydneyCalendarDate } from './accounting-preview.js'
import { replayCashLedger } from './cash-ledger.js'
import { readLiveCashState, reviewLiveCashSource } from './draft-cash-ledger.js'
import {
  getValuationFxObservationToAud,
  ValuationFxUnavailableError,
  type ValuationFxObservation,
} from './fx-rates.js'
import {
  getAsxValuationQuote,
  assessAsxQuote,
  ValuationQuoteUnavailableError,
  type AsxQuoteObservation,
} from './asx-valuation-quote.js'
import {
  getKrakenValuationQuote,
  assessKrakenQuote,
  KrakenQuoteUnavailableError,
  type KrakenQuoteObservation,
} from './kraken-valuation-quote.js'

export interface AccountValuationIssue {
  code:
    | 'CASH_NOT_FUNDED'
    | 'QUOTE_UNAVAILABLE'
    | 'FX_UNAVAILABLE'
    | 'FX_STALE'
    | 'FX_CALENDAR_UNAVAILABLE'
  sourceId: string | null
  message: string
}

export interface AccountValuationHolding {
  assetId: string
  symbol: string
  quantity: string
  positionCount: number
  localCurrency: string
  unitPriceLocal: string | null
  unitPriceSource:
    | 'FMP'
    | 'YAHOO'
    | 'KRAKEN'
    | 'YAHOO_FALLBACK'
    | 'CRYPTO_PROVIDERS'
    | null
  quoteObservation: AsxQuoteObservation | KrakenQuoteObservation | null
  fxRateToAud: string | null
  fxSource: 'IDENTITY' | 'RBA' | 'FMP_FALLBACK' | 'YAHOO_FALLBACK' | null
  fxObservation: ValuationFxObservation | null
  valueAud: string | null
}

export interface AccountValuationCash {
  currency: string
  endingAmount: string
  fxRateToAud: string | null
  fxSource: 'IDENTITY' | 'RBA' | 'FMP_FALLBACK' | 'YAHOO_FALLBACK' | null
  valueAud: string | null
  fxObservation: ValuationFxObservation | null
}

export interface AccountValuation {
  accountId: string
  reportingCurrency: 'AUD'
  valuationDate: string
  checkedAt: string
  methodologyVersion: 'aud-live-account-valuation-v1'
  completeness: 'COMPLETE' | 'INCOMPLETE'
  holdings: AccountValuationHolding[]
  cash: AccountValuationCash[]
  totalHoldingsAud: string | null
  totalCashAud: string | null
  totalValueAud: string | null
  issues: AccountValuationIssue[]
  sourceFingerprint: string
}

async function readValuationSnapshot(userId: string, accountId: string) {
  return prisma.$transaction(
    async (db) => {
      await lockOwnedTradingAccount(db, userId, accountId)
      const now = new Date()
      const state = await readLiveCashState(
        db,
        userId,
        accountId,
        now,
        undefined,
        true
      )
      if (state.account.status !== 'ACTIVE')
        throw Object.assign(
          new Error('Live valuation requires an active real account'),
          {
            name: 'Accounting Conflict',
            status: 409,
          }
        )
      const review = await reviewLiveCashSource(db, userId, accountId, state)
      if (review.cashCompleteness !== 'COMPLETE')
        throw Object.assign(
          new Error(
            'Current account source and cash history must be complete before valuation'
          ),
          { name: 'Accounting Conflict', status: 409 }
        )
      if (state.hasRetainedSplitHistory)
        throw Object.assign(
          new Error(
            'Live valuation requires a verified price basis for retained split history'
          ),
          { name: 'Accounting Conflict', status: 409 }
        )

      const commands = [
        ...[...state.history.effective.values()].filter(
          (command) => command !== null
        ),
        ...state.liveCommands,
      ]
      const replay = replayCashLedger(accountId, state.opening, commands, now)
      const positions = await db.position.findMany({
        where: { userId, accountId, voidedAt: null },
        orderBy: { id: 'asc' },
        select: {
          assetId: true,
          quantity: true,
          asset: {
            select: {
              symbol: true,
              assetType: true,
              exchange: { select: { currency: true, code: true } },
            },
          },
        },
      })

      const issues: AccountValuationIssue[] = []
      if (!replay.funded)
        issues.push({
          code: 'CASH_NOT_FUNDED',
          sourceId: null,
          message: 'The dated cash replay has one or more unfunded balances.',
        })

      const cash: AccountValuationCash[] = replay.balances.map((balance) => {
        if (balance.currency !== 'AUD') {
          issues.push({
            code: 'FX_UNAVAILABLE',
            sourceId: `cash:${balance.currency}`,
            message: `Dated AUD FX provenance is unavailable for ${balance.currency}.`,
          })
          return {
            currency: balance.currency,
            endingAmount: balance.endingAmount,
            fxRateToAud: null,
            fxSource: null,
            valueAud: null,
            fxObservation: null,
          }
        }
        return {
          currency: balance.currency,
          endingAmount: balance.endingAmount,
          fxRateToAud: '1',
          fxSource: 'IDENTITY',
          valueAud: balance.endingAmount,
          fxObservation: null,
        }
      })

      const aggregated = new Map<string, AccountValuationHolding>()
      for (const position of positions) {
        const quantity = new AccountingDecimal(String(position.quantity))
        if (quantity.lte(0)) continue
        const existing = aggregated.get(position.assetId)
        if (existing) {
          existing.quantity = new AccountingDecimal(existing.quantity)
            .plus(quantity)
            .toFixed()
          existing.positionCount += 1
        } else {
          aggregated.set(position.assetId, {
            assetId: position.assetId,
            symbol: position.asset.symbol,
            quantity: quantity.toFixed(),
            positionCount: 1,
            localCurrency: position.asset.exchange.currency,
            unitPriceLocal: null,
            unitPriceSource: null,
            quoteObservation: null,
            fxRateToAud: null,
            fxSource: null,
            fxObservation: null,
            valueAud: null,
          })
          issues.push({
            code: 'QUOTE_UNAVAILABLE',
            sourceId: position.assetId,
            message: `Verified dated market-price provenance is unavailable for ${position.asset.symbol}.`,
          })
        }
      }

      const holdings = [...aggregated.values()]
      const targets = new Map<
        string,
        {
          assetId: string
          symbol: string
          venue: 'ASX' | 'KRAKEN'
          currency: 'AUD' | 'USD'
        }
      >()
      for (const { assetId, asset } of positions) {
        if (!aggregated.has(assetId)) continue
        if (
          asset.exchange.code === 'ASX' &&
          asset.exchange.currency === 'AUD' &&
          (asset.assetType === 'EQUITY' || asset.assetType === 'ETF')
        )
          targets.set(assetId, {
            assetId,
            symbol: asset.symbol,
            venue: 'ASX',
            currency: 'AUD',
          })
        if (
          asset.assetType === 'CRYPTO' &&
          ((asset.exchange.code === 'KRAKEN' &&
            asset.exchange.currency === 'AUD') ||
            (asset.exchange.code === 'KRAKEN_USD' &&
              asset.exchange.currency === 'USD'))
        )
          targets.set(assetId, {
            assetId,
            symbol: asset.symbol,
            venue: 'KRAKEN',
            currency: asset.exchange.currency === 'USD' ? 'USD' : 'AUD',
          })
      }
      const quoteTargets = [...targets.values()]
      const cashTotal =
        replay.funded && cash.every((balance) => balance.valueAud !== null)
          ? cash
              .reduce(
                (sum, balance) =>
                  balance.valueAud === null ? sum : sum.plus(balance.valueAud),
                new AccountingDecimal(0)
              )
              .toFixed()
          : null
      const holdingsTotal = holdings.length === 0 ? '0' : null
      const total =
        cashTotal !== null && holdingsTotal !== null
          ? new AccountingDecimal(cashTotal).plus(holdingsTotal).toFixed()
          : null
      const valuation: AccountValuation = {
        accountId,
        reportingCurrency: 'AUD',
        valuationDate: sydneyCalendarDate(now),
        checkedAt: now.toISOString(),
        methodologyVersion: 'aud-live-account-valuation-v1',
        completeness: issues.length === 0 ? 'COMPLETE' : 'INCOMPLETE',
        holdings,
        cash,
        totalHoldingsAud: holdingsTotal,
        totalCashAud: cashTotal,
        totalValueAud: total,
        issues,
        sourceFingerprint: state.acceptedFingerprint,
      }
      return {
        valuation,
        quoteTargets,
        identity: JSON.stringify({
          sourceFingerprint: state.acceptedFingerprint,
          openingStatementId: state.ledger.openingStatementId,
          auditNumber: state.auditEventCount,
          valuationDate: valuation.valuationDate,
          holdings,
          cash,
          quoteTargets,
        }),
      }
    },
    { isolationLevel: 'ReadCommitted', timeout: 20000, maxWait: 5000 }
  )
}

export async function readLiveAccountValuation(
  userId: string,
  accountId: string
): Promise<AccountValuation> {
  const initial = await readValuationSnapshot(userId, accountId)
  const currencies = [
    ...new Set(
      initial.valuation.cash
        .filter((balance) => balance.currency !== 'AUD')
        .map((balance) => balance.currency)
        .concat(
          initial.quoteTargets
            .filter((target) => target.currency !== 'AUD')
            .map((target) => target.currency)
        )
    ),
  ]
  if (currencies.length === 0 && initial.quoteTargets.length === 0)
    return initial.valuation

  const observations = new Map<string, ValuationFxObservation>()
  for (const currency of currencies) {
    try {
      observations.set(
        currency,
        await getValuationFxObservationToAud(currency, new Date())
      )
    } catch (error: unknown) {
      if (!(error instanceof ValuationFxUnavailableError)) throw error
      console.warn(`Valuation FX unavailable for ${currency}: ${error.message}`)
    }
  }

  const quotes = new Map<string, AsxQuoteObservation | KrakenQuoteObservation>()
  const quoteDeadline = globalThis.AbortSignal.timeout(5000)
  for (const target of initial.quoteTargets) {
    try {
      quotes.set(
        target.assetId,
        target.venue === 'ASX'
          ? await getAsxValuationQuote(target.symbol, quoteDeadline)
          : await getKrakenValuationQuote(
              target.symbol,
              target.currency,
              quoteDeadline
            )
      )
    } catch (error: unknown) {
      if (
        !(error instanceof ValuationQuoteUnavailableError) &&
        !(error instanceof KrakenQuoteUnavailableError)
      )
        throw error
      console.warn(
        `Valuation quote unavailable for ${target.symbol}: ${error.message}`
      )
    }
  }

  const final = await readValuationSnapshot(userId, accountId)
  if (final.identity !== initial.identity)
    throw Object.assign(
      new Error(
        'Account changed while obtaining market observations. Refresh and try again.'
      ),
      {
        name: 'Accounting Conflict',
        status: 409,
      }
    )
  const valuation = final.valuation
  const assessedAt = new Date()
  valuation.issues = valuation.issues.filter(
    (issue) => issue.code !== 'FX_UNAVAILABLE'
  )
  function resolveFx(currency: string, sourceId: string) {
    if (currency === 'AUD')
      return {
        fxRateToAud: '1',
        fxSource: 'IDENTITY' as const,
        fxObservation: null,
      }
    const observation = observations.get(currency)
    if (!observation) {
      valuation.issues.push({
        code: 'FX_UNAVAILABLE',
        sourceId,
        message: `A dated RBA observation is unavailable for ${currency}.`,
      })
    } else if (observation.freshness !== 'CURRENT') {
      valuation.issues.push({
        code:
          observation.freshness === 'STALE'
            ? 'FX_STALE'
            : 'FX_CALENDAR_UNAVAILABLE',
        sourceId,
        message:
          observation.freshness === 'STALE'
            ? `The RBA observation for ${currency} exceeds three NSW publication business days.`
            : `The RBA publication calendar is not verified for ${currency}'s observation range.`,
      })
    }
    return {
      fxRateToAud:
        observation?.freshness === 'CURRENT' ? observation.rateToAud : null,
      fxSource:
        observation?.freshness === 'CURRENT' ? observation.source : null,
      fxObservation: observation ?? null,
    }
  }
  const targetsByAsset = new Map(
    final.quoteTargets.map((target) => [target.assetId, target])
  )
  valuation.holdings = valuation.holdings.map<AccountValuationHolding>(
    (holding) => {
      const target = targetsByAsset.get(holding.assetId)
      if (!target) return holding
      const fx = resolveFx(target.currency, holding.assetId)
      const raw = quotes.get(holding.assetId)
      if (!raw) return { ...holding, ...fx }
      const observation =
        raw.source === 'KRAKEN'
          ? assessKrakenQuote(raw, assessedAt)
          : assessAsxQuote(raw, assessedAt)
      valuation.issues = valuation.issues.filter(
        (issue) =>
          !(
            issue.code === 'QUOTE_UNAVAILABLE' &&
            issue.sourceId === holding.assetId
          )
      )
      if (observation.freshness !== 'CURRENT') {
        valuation.issues.push({
          code: 'QUOTE_UNAVAILABLE',
          sourceId: holding.assetId,
          message:
            observation.source === 'KRAKEN'
              ? `Kraken trade for ${holding.symbol} is unavailable for valuation: ${observation.freshness}.`
              : `ASX quote for ${holding.symbol} is unavailable for valuation: ${observation.freshness}. A last trade is not a verified session close.`,
        })
        return { ...holding, ...fx, quoteObservation: observation }
      }
      return {
        ...holding,
        unitPriceLocal: observation.price,
        unitPriceSource: observation.source,
        quoteObservation: observation,
        ...fx,
        valueAud:
          fx.fxRateToAud === null
            ? null
            : new AccountingDecimal(holding.quantity)
                .mul(observation.price)
                .mul(fx.fxRateToAud)
                .toFixed(12),
      }
    }
  )
  valuation.totalHoldingsAud = valuation.holdings.every(
    (holding) => holding.valueAud !== null
  )
    ? valuation.holdings
        .reduce(
          (sum, holding) =>
            holding.valueAud === null ? sum : sum.plus(holding.valueAud),
          new AccountingDecimal(0)
        )
        .toFixed()
    : null
  valuation.cash = valuation.cash.map((balance) => {
    if (balance.currency === 'AUD') return balance
    const fx = resolveFx(balance.currency, `cash:${balance.currency}`)
    return {
      ...balance,
      ...fx,
      valueAud:
        fx.fxRateToAud === null
          ? null
          : new AccountingDecimal(balance.endingAmount)
              .mul(fx.fxRateToAud)
              .toFixed(12),
    }
  })
  valuation.totalCashAud =
    !valuation.issues.some((issue) => issue.code === 'CASH_NOT_FUNDED') &&
    valuation.cash.every((balance) => balance.valueAud !== null)
      ? valuation.cash
          .reduce(
            (sum, balance) =>
              balance.valueAud === null ? sum : sum.plus(balance.valueAud),
            new AccountingDecimal(0)
          )
          .toFixed()
      : null
  valuation.totalValueAud =
    valuation.totalCashAud !== null && valuation.totalHoldingsAud !== null
      ? new AccountingDecimal(valuation.totalCashAud)
          .plus(valuation.totalHoldingsAud)
          .toFixed()
      : null
  valuation.completeness =
    valuation.issues.length === 0 ? 'COMPLETE' : 'INCOMPLETE'
  return valuation
}
