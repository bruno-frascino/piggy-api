import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ quote: vi.fn() }))
vi.mock('yahoo-finance2', () => ({
  default: class {
    quote = mocks.quote
  },
}))
import {
  getAsxValuationQuote,
  assessAsxQuote,
  ValuationQuoteUnavailableError,
} from './asx-valuation-quote.js'

function quote(overrides: Record<string, unknown> = {}) {
  return {
    symbol: 'BHP.AX',
    currency: 'AUD',
    exchange: 'ASX',
    exchangeTimezoneName: 'Australia/Sydney',
    quoteType: 'EQUITY',
    marketState: 'REGULAR',
    regularMarketPrice: 42.125,
    regularMarketTime: new Date('2026-11-23T00:40:00Z'),
    ...overrides,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-23T01:00:00Z'))
  mocks.quote.mockReset().mockResolvedValue(quote())
})
afterEach(() => vi.useRealTimers())

describe('ASX valuation quote provenance', () => {
  it('retains the actual quote timestamp and accepts exactly twenty minutes, including ETFs', async () => {
    mocks.quote.mockResolvedValue(quote({ quoteType: 'ETF' }))
    const observation = await getAsxValuationQuote('BHP.AX')
    expect(observation).toMatchObject({
      price: '42.125',
      currency: 'AUD',
      exchange: 'ASX',
      source: 'YAHOO',
      observedAt: '2026-11-23T00:40:00.000Z',
      retrievedAt: '2026-11-23T01:00:00.000Z',
      sessionDate: '2026-11-23',
      freshness: 'CURRENT',
    })
    expect(mocks.quote).toHaveBeenCalledWith(
      'BHP.AX',
      {},
      {
        fetchOptions: { signal: expect.anything() },
      }
    )
    vi.setSystemTime(new Date('2026-11-23T01:00:00.001Z'))
    expect(assessAsxQuote(observation, new Date()).freshness).toBe('STALE')
  })

  it.each([
    { symbol: 'BHP' },
    { symbol: 'OTHER.AX' },
    { currency: 'USD' },
    { currency: undefined },
    { exchange: 'NYQ' },
    { quoteType: 'CRYPTOCURRENCY' },
    { exchangeTimezoneName: 'UTC' },
    { regularMarketPrice: 0 },
    { regularMarketPrice: -1 },
    { regularMarketPrice: Infinity },
    { regularMarketPrice: NaN },
    { regularMarketTime: undefined },
    { regularMarketTime: new Date('invalid') },
    { regularMarketTime: new Date('2026-11-23T01:00:01Z') },
  ])(
    'rejects unverifiable identity, currency, price or time: %j',
    async (overrides) => {
      mocks.quote.mockResolvedValue(quote(overrides))
      await expect(getAsxValuationQuote('BHP.AX')).rejects.toBeInstanceOf(
        ValuationQuoteUnavailableError
      )
    }
  )

  it.each([
    ['2026-11-23T01:00:00Z', '2026-11-23T00:39:59Z', 'REGULAR', 'STALE'],
    ['2026-11-23T01:00:00Z', '2026-11-20T04:00:00Z', 'REGULAR', 'STALE'],
    ['2026-11-23T01:00:00Z', '2026-11-23T00:59:00Z', 'CLOSED', 'STALE'],
    [
      '2026-11-23T05:05:00Z',
      '2026-11-23T04:59:00Z',
      'REGULAR',
      'MARKET_TRANSITION',
    ],
    [
      '2026-11-23T06:00:00Z',
      '2026-11-23T05:10:00Z',
      'CLOSED',
      'SESSION_CLOSE_UNVERIFIED',
    ],
    [
      '2026-11-22T22:00:00Z',
      '2026-11-20T05:10:00Z',
      'CLOSED',
      'SESSION_CLOSE_UNVERIFIED',
    ],
    [
      '2028-01-03T01:00:00Z',
      '2028-01-03T00:59:00Z',
      'REGULAR',
      'CALENDAR_UNAVAILABLE',
    ],
  ])(
    'does not mistake retrieval time or a last trade for a verified current/closing price at %s',
    async (now, time, marketState, freshness) => {
      vi.setSystemTime(new Date(now))
      mocks.quote.mockResolvedValue(
        quote({ regularMarketTime: new Date(time), marketState })
      )
      expect(await getAsxValuationQuote('BHP.AX')).toMatchObject({
        freshness,
        observedAt: new Date(time).toISOString(),
      })
    }
  )

  it('bounds known provider failures and propagates programming errors', async () => {
    mocks.quote.mockRejectedValueOnce(
      Object.assign(new Error('timeout'), { name: 'TimeoutError' })
    )
    await expect(getAsxValuationQuote('BHP.AX')).rejects.toBeInstanceOf(
      ValuationQuoteUnavailableError
    )
    mocks.quote.mockRejectedValueOnce(new Error('programming failure'))
    await expect(getAsxValuationQuote('BHP.AX')).rejects.toThrow(
      'programming failure'
    )
    await expect(getAsxValuationQuote('BHP')).rejects.toThrow(
      /exact .AX symbol/
    )
  })

  it('does not make another network request once the account quote deadline has elapsed', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(
      getAsxValuationQuote('BHP.AX', controller.signal)
    ).rejects.toThrow(/deadline exceeded/)
    expect(mocks.quote).not.toHaveBeenCalled()
  })
})
