import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  positionFindMany: vi.fn(),
  lock: vi.fn(),
  readCashState: vi.fn(),
  reviewSource: vi.fn(),
  replay: vi.fn(),
  fx: vi.fn(),
  quote: vi.fn(),
  krakenQuote: vi.fn(),
  inTransaction: false,
}))

vi.mock('./prisma.js', () => ({
  prisma: {
    $transaction: async (callback: (db: unknown) => unknown) => {
      mocks.inTransaction = true
      try {
        return await callback({
          position: { findMany: mocks.positionFindMany },
        })
      } finally {
        mocks.inTransaction = false
      }
    },
  },
}))
vi.mock('./account-lock.js', () => ({ lockOwnedTradingAccount: mocks.lock }))
vi.mock('./draft-cash-ledger.js', () => ({
  readLiveCashState: mocks.readCashState,
  reviewLiveCashSource: mocks.reviewSource,
}))
vi.mock('./cash-ledger.js', () => ({ replayCashLedger: mocks.replay }))
vi.mock('./fx-rates.js', () => ({
  getValuationFxObservationToAud: mocks.fx,
  ValuationFxUnavailableError: class extends Error {},
}))
vi.mock('./asx-valuation-quote.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./asx-valuation-quote.js')>()),
  getAsxValuationQuote: mocks.quote,
}))
vi.mock('./kraken-valuation-quote.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./kraken-valuation-quote.js')>()),
  getKrakenValuationQuote: mocks.krakenQuote,
}))

import { readLiveAccountValuation } from './account-valuation.js'
import { ValuationFxUnavailableError } from './fx-rates.js'
import {
  ValuationQuoteUnavailableError,
  type AsxQuoteObservation,
} from './asx-valuation-quote.js'

function cashState(auditEventCount = 0) {
  return {
    account: { status: 'ACTIVE' },
    ledger: { openingStatementId: 's1' },
    auditEventCount,
    hasRetainedSplitHistory: false,
    acceptedFingerprint: 'a'.repeat(64),
    opening: { openingDate: '2026-10-01', cashBalances: [] },
    history: { effective: new Map() },
    liveCommands: [],
  }
}

const observation = {
  currency: 'USD',
  source: 'RBA',
  sourceUrl: 'https://www.rba.gov.au/statistics/tables/csv/f11.1-data.csv',
  observationDate: '2026-11-20',
  retrievedAt: '2026-11-23T06:00:00Z',
  foreignUnitsPerAud: '0.5',
  rateToAud: '2',
  ageBusinessDays: 1,
  freshness: 'CURRENT',
  calendarVersion: 'rba-nsw-2026-2027-v1',
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.lock.mockResolvedValue(undefined)
  mocks.readCashState.mockResolvedValue(cashState())
  mocks.fx.mockRejectedValue(new ValuationFxUnavailableError('RBA unavailable'))
  mocks.quote
    .mockReset()
    .mockRejectedValue(new ValuationQuoteUnavailableError('Quote unavailable'))
  mocks.krakenQuote.mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  mocks.reviewSource.mockResolvedValue({ cashCompleteness: 'COMPLETE' })
  mocks.replay.mockReturnValue({ funded: true, balances: [] })
  mocks.positionFindMany.mockResolvedValue([])
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('live account valuation', () => {
  it('returns a complete cash-only AUD valuation with identity FX', async () => {
    mocks.replay.mockReturnValue({
      funded: true,
      balances: [{ currency: 'AUD', endingAmount: '250' }],
    })
    const result = await readLiveAccountValuation('u1', 'a1')
    expect(result).toMatchObject({
      completeness: 'COMPLETE',
      totalHoldingsAud: '0',
      totalCashAud: '250',
      totalValueAud: '250',
      cash: [
        {
          currency: 'AUD',
          endingAmount: '250',
          fxRateToAud: '1',
          fxSource: 'IDENTITY',
          valueAud: '250',
        },
      ],
    })
    expect(mocks.lock).toHaveBeenCalledWith(expect.anything(), 'u1', 'a1')
  })

  it('retains non-AUD cash and holdings but does not invent a value without provenance', async () => {
    mocks.replay.mockReturnValue({
      funded: true,
      balances: [
        { currency: 'AUD', endingAmount: '250' },
        { currency: 'USD', endingAmount: '20' },
      ],
    })
    mocks.positionFindMany.mockResolvedValue([
      {
        assetId: 'asset1',
        quantity: 3,
        asset: { symbol: 'AAPL', exchange: { currency: 'USD' } },
      },
      {
        assetId: 'asset1',
        quantity: 2,
        asset: { symbol: 'AAPL', exchange: { currency: 'USD' } },
      },
    ])
    const result = await readLiveAccountValuation('u1', 'a1')
    expect(result).toMatchObject({
      completeness: 'INCOMPLETE',
      totalHoldingsAud: null,
      totalCashAud: null,
      totalValueAud: null,
      cash: [
        { currency: 'AUD', valueAud: '250' },
        {
          currency: 'USD',
          endingAmount: '20',
          fxRateToAud: null,
          fxSource: null,
          valueAud: null,
        },
      ],
      holdings: [
        {
          symbol: 'AAPL',
          quantity: '5',
          positionCount: 2,
          unitPriceLocal: null,
          valueAud: null,
        },
      ],
    })
    expect(result.issues.map((issue) => issue.code)).toEqual([
      'QUOTE_UNAVAILABLE',
      'FX_UNAVAILABLE',
    ])
  })

  it('does not present a total for an unfunded cash replay', async () => {
    mocks.replay.mockReturnValue({
      funded: false,
      balances: [{ currency: 'AUD', endingAmount: '20' }],
    })
    const result = await readLiveAccountValuation('u1', 'a1')
    expect(result).toMatchObject({
      completeness: 'INCOMPLETE',
      totalCashAud: null,
      totalValueAud: null,
      issues: [{ code: 'CASH_NOT_FUNDED' }],
    })
  })

  it('rejects archived or incomplete and stale source reviews', async () => {
    mocks.readCashState.mockResolvedValueOnce({ account: { status: 'CLOSED' } })
    await expect(readLiveAccountValuation('u1', 'a1')).rejects.toMatchObject({
      status: 409,
    })
    expect(mocks.reviewSource).not.toHaveBeenCalled()
    mocks.reviewSource.mockResolvedValueOnce({ cashCompleteness: 'INCOMPLETE' })
    await expect(readLiveAccountValuation('u1', 'a1')).rejects.toMatchObject({
      status: 409,
    })
    expect(mocks.positionFindMany).not.toHaveBeenCalled()
  })

  it('independently rejects retained splits even if the cash review is complete', async () => {
    mocks.readCashState.mockResolvedValueOnce({
      ...cashState(),
      hasRetainedSplitHistory: true,
    })
    await expect(readLiveAccountValuation('u1', 'a1')).rejects.toMatchObject({
      status: 409,
      message: /verified price basis for retained split history/,
    })
    expect(mocks.reviewSource).toHaveBeenCalled()
    expect(mocks.replay).not.toHaveBeenCalled()
    expect(mocks.positionFindMany).not.toHaveBeenCalled()
    expect(mocks.quote).not.toHaveBeenCalled()
    expect(mocks.krakenQuote).not.toHaveBeenCalled()
    expect(mocks.fx).not.toHaveBeenCalled()
  })

  it('obtains dated FX outside the account lock and revalidates before presenting a cash-only value', async () => {
    mocks.replay.mockReturnValue({
      funded: true,
      balances: [
        { currency: 'AUD', endingAmount: '10' },
        { currency: 'USD', endingAmount: '20' },
      ],
    })
    mocks.fx.mockImplementation(async () => {
      expect(mocks.inTransaction).toBe(false)
      return observation
    })
    const result = await readLiveAccountValuation('u1', 'a1')
    expect(result).toMatchObject({
      completeness: 'COMPLETE',
      totalCashAud: '50',
      totalValueAud: '50',
      cash: [
        { currency: 'AUD', valueAud: '10' },
        {
          currency: 'USD',
          fxSource: 'RBA',
          valueAud: '40.000000000000',
          fxObservation: observation,
        },
      ],
    })
    expect(mocks.readCashState).toHaveBeenCalledTimes(2)
    expect(mocks.reviewSource).toHaveBeenCalledTimes(2)
  })

  it.each(['STALE', 'CALENDAR_UNAVAILABLE'])(
    'retains %s FX provenance but leaves the value and total unavailable',
    async (freshness) => {
      mocks.replay.mockReturnValue({
        funded: true,
        balances: [{ currency: 'USD', endingAmount: '20' }],
      })
      mocks.fx.mockResolvedValue({ ...observation, freshness })
      const result = await readLiveAccountValuation('u1', 'a1')
      expect(result).toMatchObject({
        completeness: 'INCOMPLETE',
        totalCashAud: null,
        totalValueAud: null,
        cash: [
          { valueAud: null, fxRateToAud: null, fxObservation: { freshness } },
        ],
      })
      expect(result.issues[0].code).toBe(
        freshness === 'STALE' ? 'FX_STALE' : 'FX_CALENDAR_UNAVAILABLE'
      )
    }
  )

  it('rejects a concurrent cash-only audit change even when the trade source fingerprint is unchanged', async () => {
    mocks.replay.mockReturnValue({
      funded: true,
      balances: [{ currency: 'USD', endingAmount: '20' }],
    })
    mocks.fx.mockResolvedValue(observation)
    mocks.readCashState
      .mockResolvedValueOnce(cashState(0))
      .mockResolvedValueOnce(cashState(1))
    await expect(readLiveAccountValuation('u1', 'a1')).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/Account changed/),
    })
  })

  it('does not hide unexpected provider errors as unavailable market data', async () => {
    mocks.replay.mockReturnValue({
      funded: true,
      balances: [{ currency: 'USD', endingAmount: '20' }],
    })
    mocks.fx.mockRejectedValue(new Error('programming failure'))
    await expect(readLiveAccountValuation('u1', 'a1')).rejects.toThrow(
      'programming failure'
    )
  })

  function asxHolding() {
    return {
      assetId: 'bhp',
      quantity: 2,
      asset: {
        symbol: 'BHP.AX',
        assetType: 'EQUITY',
        exchange: { currency: 'AUD', code: 'ASX' },
      },
    }
  }
  function asxObservation(): AsxQuoteObservation {
    return {
      symbol: 'BHP.AX',
      currency: 'AUD',
      exchange: 'ASX',
      source: 'YAHOO',
      sourceUrl: 'https://finance.yahoo.com/quote/BHP.AX/',
      price: '42.125',
      observedAt: '2026-11-23T00:50:00Z',
      retrievedAt: '2026-11-23T01:00:00Z',
      sessionDate: '2026-11-23',
      providerMarketState: 'REGULAR',
      freshness: 'CURRENT',
      calendarVersion: 'asx-cash-2026-2027-v1',
    }
  }

  it('fetches one quote per ASX holding outside locks and includes cash, not realised P&L', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-23T01:00:00Z'))
    mocks.positionFindMany.mockResolvedValue([
      asxHolding(),
      { ...asxHolding(), quantity: 3 },
    ])
    mocks.replay.mockReturnValue({
      funded: true,
      balances: [{ currency: 'AUD', endingAmount: '100' }],
    })
    mocks.quote.mockImplementation(async () => {
      expect(mocks.inTransaction).toBe(false)
      return asxObservation()
    })
    expect(await readLiveAccountValuation('u1', 'a1')).toMatchObject({
      completeness: 'COMPLETE',
      totalCashAud: '100',
      totalHoldingsAud: '210.625',
      totalValueAud: '310.625',
      holdings: [
        {
          quantity: '5',
          unitPriceLocal: '42.125',
          unitPriceSource: 'YAHOO',
          fxSource: 'IDENTITY',
          quoteObservation: { freshness: 'CURRENT' },
        },
      ],
      issues: [],
    })
    expect(mocks.quote).toHaveBeenCalledExactlyOnceWith(
      'BHP.AX',
      expect.anything()
    )
    expect(mocks.readCashState).toHaveBeenCalledTimes(2)
  })

  it('reassesses the quote at the final snapshot instead of trusting an earlier freshness flag', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-23T01:00:00Z'))
    mocks.positionFindMany.mockResolvedValue([asxHolding()])
    mocks.quote.mockImplementation(async () => {
      vi.setSystemTime(new Date('2026-11-23T01:10:00.001Z'))
      return asxObservation()
    })
    expect(await readLiveAccountValuation('u1', 'a1')).toMatchObject({
      completeness: 'INCOMPLETE',
      totalValueAud: null,
      totalHoldingsAud: null,
      holdings: [
        {
          unitPriceLocal: null,
          valueAud: null,
          quoteObservation: { freshness: 'STALE' },
        },
      ],
    })
  })

  it('does not certify a last-trade quote as the latest session close', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-23T06:00:00Z'))
    mocks.positionFindMany.mockResolvedValue([asxHolding()])
    mocks.quote.mockResolvedValue(asxObservation())
    expect(await readLiveAccountValuation('u1', 'a1')).toMatchObject({
      completeness: 'INCOMPLETE',
      totalHoldingsAud: null,
      holdings: [
        {
          valueAud: null,
          quoteObservation: { freshness: 'SESSION_CLOSE_UNVERIFIED' },
        },
      ],
    })
  })

  it('rejects concurrent quantity changes after retrieving a quote', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-23T01:00:00Z'))
    mocks.positionFindMany
      .mockResolvedValueOnce([asxHolding()])
      .mockResolvedValueOnce([{ ...asxHolding(), quantity: 3 }])
    mocks.quote.mockResolvedValue(asxObservation())
    await expect(readLiveAccountValuation('u1', 'a1')).rejects.toMatchObject({
      status: 409,
    })
  })

  it('does not infer ASX eligibility from AUD currency or a symbol suffix alone', async () => {
    const holding = asxHolding()
    mocks.positionFindMany.mockResolvedValue([
      {
        ...holding,
        asset: {
          ...holding.asset,
          exchange: { currency: 'AUD', code: 'OTHER' },
        },
      },
    ])
    expect(await readLiveAccountValuation('u1', 'a1')).toMatchObject({
      completeness: 'INCOMPLETE',
      holdings: [{ valueAud: null }],
    })
    expect(mocks.quote).not.toHaveBeenCalled()
  })

  it('does not mask unexpected quote-provider programming errors', async () => {
    mocks.positionFindMany.mockResolvedValue([asxHolding()])
    mocks.quote.mockRejectedValue(new Error('programming failure'))
    await expect(readLiveAccountValuation('u1', 'a1')).rejects.toThrow(
      'programming failure'
    )
  })

  it('values direct Kraken AUD trades outside the lock and rechecks their age', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'))
    mocks.positionFindMany.mockResolvedValue([
      {
        assetId: 'btc',
        quantity: 0.5,
        asset: {
          symbol: 'BTC-AUD',
          assetType: 'CRYPTO',
          exchange: { code: 'KRAKEN', currency: 'AUD' },
        },
      },
    ])
    mocks.krakenQuote.mockImplementation(async () => {
      expect(mocks.inTransaction).toBe(false)
      return {
        symbol: 'BTC-AUD',
        exchange: 'KRAKEN',
        currency: 'AUD',
        source: 'KRAKEN',
        sourceUrl: 'https://api.kraken.com/0/public/Trades',
        price: '70000',
        observedAt: '2026-12-11T11:50:00Z',
        retrievedAt: '2026-12-11T12:00:00Z',
        freshness: 'CURRENT',
      }
    })
    expect(await readLiveAccountValuation('u1', 'a1')).toMatchObject({
      completeness: 'COMPLETE',
      totalHoldingsAud: '35000',
      totalValueAud: '35000',
      holdings: [{ unitPriceSource: 'KRAKEN', valueAud: '35000.000000000000' }],
    })
    expect(mocks.readCashState).toHaveBeenCalledTimes(2)
    vi.setSystemTime(new Date('2026-12-11T12:10:00.001Z'))
    expect(await readLiveAccountValuation('u1', 'a1')).toMatchObject({
      completeness: 'INCOMPLETE',
      totalValueAud: null,
      holdings: [{ valueAud: null, quoteObservation: { freshness: 'STALE' } }],
    })
  })

  function krakenUsdHolding() {
    return {
      assetId: 'btc',
      quantity: 0.5,
      asset: {
        symbol: 'BTC-USD',
        assetType: 'CRYPTO',
        exchange: { code: 'KRAKEN_USD', currency: 'USD' },
      },
    }
  }
  function krakenUsdQuote() {
    return {
      symbol: 'BTC-USD',
      exchange: 'KRAKEN',
      currency: 'USD',
      source: 'KRAKEN',
      sourceUrl: 'https://api.kraken.com/0/public/Trades',
      price: '70000',
      observedAt: '2026-12-11T11:50:00Z',
      retrievedAt: '2026-12-11T12:00:00Z',
      freshness: 'CURRENT',
    }
  }
  it('values direct Kraken USD holdings using the same dated FX observation as USD cash', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'))
    mocks.positionFindMany.mockResolvedValue([krakenUsdHolding()])
    mocks.replay.mockReturnValue({
      funded: true,
      balances: [{ currency: 'USD', endingAmount: '20' }],
    })
    mocks.fx.mockImplementation(async () => {
      expect(mocks.inTransaction).toBe(false)
      return observation
    })
    mocks.krakenQuote.mockImplementation(async () => {
      expect(mocks.inTransaction).toBe(false)
      return krakenUsdQuote()
    })
    expect(await readLiveAccountValuation('u1', 'a1')).toMatchObject({
      completeness: 'COMPLETE',
      totalHoldingsAud: '70000',
      totalCashAud: '40',
      totalValueAud: '70040',
      holdings: [
        {
          unitPriceLocal: '70000',
          valueAud: '70000.000000000000',
          fxRateToAud: '2',
          fxSource: 'RBA',
          fxObservation: observation,
        },
      ],
      cash: [{ valueAud: '40.000000000000', fxObservation: observation }],
    })
    expect(mocks.fx).toHaveBeenCalledTimes(1)
    expect(mocks.krakenQuote).toHaveBeenCalledExactlyOnceWith(
      'BTC-USD',
      'USD',
      expect.anything()
    )
    expect(mocks.readCashState).toHaveBeenCalledTimes(2)
  })

  it.each(['STALE', 'CALENDAR_UNAVAILABLE', 'UNAVAILABLE'])(
    'retains a current USD quote but does not calculate AUD value when FX is %s',
    async (freshness) => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-12-11T12:00:00Z'))
      mocks.positionFindMany.mockResolvedValue([krakenUsdHolding()])
      mocks.krakenQuote.mockResolvedValue(krakenUsdQuote())
      if (freshness !== 'UNAVAILABLE')
        mocks.fx.mockResolvedValue({ ...observation, freshness })
      const result = await readLiveAccountValuation('u1', 'a1')
      expect(result).toMatchObject({
        completeness: 'INCOMPLETE',
        totalValueAud: null,
        holdings: [
          {
            unitPriceLocal: '70000',
            valueAud: null,
            fxRateToAud: null,
            fxObservation: freshness === 'UNAVAILABLE' ? null : { freshness },
          },
        ],
      })
      expect(result.issues).toContainEqual(
        expect.objectContaining({
          sourceId: 'btc',
          code:
            freshness === 'UNAVAILABLE'
              ? 'FX_UNAVAILABLE'
              : freshness === 'STALE'
                ? 'FX_STALE'
                : 'FX_CALENDAR_UNAVAILABLE',
        })
      )
    }
  )

  it('does not use a stale USD trade even with a current FX observation', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-11T12:10:00.001Z'))
    mocks.positionFindMany.mockResolvedValue([krakenUsdHolding()])
    mocks.krakenQuote.mockResolvedValue(krakenUsdQuote())
    mocks.fx.mockResolvedValue(observation)
    expect(await readLiveAccountValuation('u1', 'a1')).toMatchObject({
      completeness: 'INCOMPLETE',
      totalValueAud: null,
      holdings: [
        {
          unitPriceLocal: null,
          valueAud: null,
          quoteObservation: { freshness: 'STALE' },
          fxObservation: observation,
        },
      ],
      issues: [
        expect.objectContaining({ code: 'QUOTE_UNAVAILABLE', sourceId: 'btc' }),
      ],
    })
  })

  it('does not use a Kraken USD quote for a mismatched venue or type', async () => {
    mocks.positionFindMany.mockResolvedValue([
      {
        ...krakenUsdHolding(),
        asset: {
          ...krakenUsdHolding().asset,
          exchange: { code: 'KRAKEN', currency: 'USD' },
        },
      },
    ])
    expect(await readLiveAccountValuation('u1', 'a1')).toMatchObject({
      completeness: 'INCOMPLETE',
      totalValueAud: null,
    })
    expect(mocks.krakenQuote).not.toHaveBeenCalled()
  })
})
