import { prisma } from './prisma.js'
import { lockOwnedTradingAccount } from './account-lock.js'
import { sydneyCalendarDate } from './accounting-preview.js'
import { AccountingDecimal, isAccountingDate } from './accounting-values.js'
import { replayCashLedger } from './cash-ledger.js'
import { readLiveCashState, reviewLiveCashSource } from './draft-cash-ledger.js'
import {
  projectStoredParcelQuantityAt,
  readStoredSplitHistory,
} from './stored-parcel-inventory.js'

/** Internal effective-history snapshot, not a valuation or a previously recorded revision. */
export async function readHistoricalAccountInventory(
  userId: string,
  accountId: string,
  date: string
) {
  if (!isAccountingDate(date))
    throw Object.assign(new Error('Invalid historical inventory date'), {
      status: 400,
      name: 'Validation Error',
    })
  return prisma.$transaction(
    async (db) => {
      await lockOwnedTradingAccount(db, userId, accountId)
      const now = new Date()
      if (date >= sydneyCalendarDate(now))
        throw Object.assign(
          new Error(
            'Historical inventory requires a completed Sydney calendar day'
          ),
          { status: 400, name: 'Validation Error' }
        )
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
          new Error('Historical inventory requires an active real account'),
          {
            status: 409,
            name: 'Accounting Conflict',
          }
        )
      if (date < state.opening.openingDate)
        throw Object.assign(
          new Error('Historical inventory predates the confirmed opening'),
          {
            status: 422,
            name: 'Accounting Conflict',
          }
        )
      const review = await reviewLiveCashSource(db, userId, accountId, state)
      if (review.cashCompleteness !== 'COMPLETE')
        throw Object.assign(
          new Error(
            'Current account source and cash history must be complete before historical inventory'
          ),
          {
            status: 409,
            name: 'Accounting Conflict',
          }
        )
      const commands = [
        ...[...state.history.effective.values()].filter(
          (command) => command !== null
        ),
        ...state.liveCommands,
      ]
      const completeReplay = replayCashLedger(
        accountId,
        state.opening,
        commands,
        now
      )
      if (!completeReplay.funded)
        throw Object.assign(
          new Error('The effective cash history is not funded'),
          {
            status: 409,
            name: 'Accounting Conflict',
          }
        )
      const cash = replayCashLedger(
        accountId,
        state.opening,
        commands.filter((command) => command.effectiveDate <= date),
        now
      )
      const where = { userId, accountId, voidedAt: null }
      const positions = await db.position.findMany({
        where,
        orderBy: { id: 'asc' },
        take: 5001,
        select: {
          id: true,
          accountId: true,
          assetId: true,
          openDate: true,
          asset: {
            select: { symbol: true, exchange: { select: { currency: true } } },
          },
        },
      })
      const trades = await db.transaction.findMany({
        where: { voidedAt: null, position: where },
        orderBy: [{ date: 'asc' }, { id: 'asc' }],
        take: 50001,
        select: {
          id: true,
          positionId: true,
          type: true,
          date: true,
          quantity: true,
        },
      })
      if (positions.length > 5000 || trades.length > 50000)
        throw Object.assign(
          new Error('Historical inventory exceeds the supported account limit'),
          {
            status: 422,
            name: 'Accounting Conflict',
          }
        )
      const splitHistory = await readStoredSplitHistory(db, accountId)
      const positionIds = new Set(positions.map((position) => position.id))
      for (const [positionId, effects] of splitHistory.effectsByPosition)
        if (
          !positionIds.has(positionId) &&
          effects.some((effect) => !effect.action.reversal)
        )
          throw new Error(
            'Split effect is outside the effective account inventory'
          )
      const tradesByPosition = new Map<string, typeof trades>()
      for (const trade of trades) {
        const rows = tradesByPosition.get(trade.positionId) ?? []
        rows.push(trade)
        tradesByPosition.set(trade.positionId, rows)
      }
      const holdings = new Map<
        string,
        {
          assetId: string
          symbol: string
          currency: string
          quantity: string
          positionCount: number
        }
      >()
      for (const position of positions) {
        const quantity = projectStoredParcelQuantityAt(
          {
            ...position,
            transactions: tradesByPosition.get(position.id) ?? [],
            splitEffects: splitHistory.effectsByPosition.get(position.id) ?? [],
            asset: {
              splitActions: splitHistory.actions.filter(
                (action) => action.assetId === position.assetId
              ),
            },
          },
          date
        )
        if (quantity === '0') continue
        const existing = holdings.get(position.assetId)
        if (existing) {
          existing.quantity = new AccountingDecimal(existing.quantity)
            .plus(quantity)
            .toFixed()
          existing.positionCount++
        } else {
          holdings.set(position.assetId, {
            assetId: position.assetId,
            symbol: position.asset.symbol,
            currency: position.asset.exchange.currency,
            quantity,
            positionCount: 1,
          })
        }
      }
      return {
        accountId,
        date,
        boundary: 'END_OF_DAY' as const,
        timezone: 'Australia/Sydney' as const,
        sourceFingerprint: state.acceptedFingerprint,
        openingStatementId: state.ledger.openingStatementId,
        auditNumber: state.auditEventCount,
        cash: cash.balances.map(
          ({ currency, endingAmount, netExternalContribution }) => ({
            currency,
            amount: endingAmount,
            netExternalContribution,
          })
        ),
        holdings: [...holdings.values()],
      }
    },
    { isolationLevel: 'ReadCommitted', timeout: 20000, maxWait: 5000 }
  )
}
