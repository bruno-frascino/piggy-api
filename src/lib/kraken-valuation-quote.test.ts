import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  assessKrakenQuote,
  getKrakenValuationQuote,
  KrakenQuoteUnavailableError,
} from './kraken-valuation-quote.js'

const now = new Date('2026-12-11T12:00:00Z')
function response(
  trades: unknown = [
    ['71398.70000', '0.01', now.getTime() / 1000 - 1200, 'b', 'm', '', 1],
  ],
  pair = 'BTC/AUD'
) {
  return {
    ok: true,
    json: async () => ({ error: [], result: { [pair]: trades, last: '1' } }),
  }
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response()))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
describe('Kraken dated trade observations', () => {
  it('uses the exchange trade timestamp, exact price and verified display pair', async () => {
    const observation = await getKrakenValuationQuote('BTC-AUD', 'AUD')
    expect(observation).toMatchObject({
      symbol: 'BTC-AUD',
      price: '71398.7',
      source: 'KRAKEN',
      currency: 'AUD',
      observedAt: '2026-12-11T11:40:00.000Z',
      retrievedAt: now.toISOString(),
      freshness: 'CURRENT',
    })
    const call = vi.mocked(fetch).mock.calls[0][0]
    expect(String(call)).toContain('pair=BTC%2FAUD')
    expect(String(call)).toContain('assetVersion=1')
    expect(
      assessKrakenQuote(observation, new Date(now.getTime() + 1)).freshness
    ).toBe('STALE')
  })

  it('uses the exact USD trade pair and rejects a different returned currency', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      response(undefined, 'BTC/USD') as Response
    )
    expect(await getKrakenValuationQuote('BTC-USD', 'USD')).toMatchObject({
      symbol: 'BTC-USD',
      currency: 'USD',
      price: '71398.7',
    })
    expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain(
      'pair=BTC%2FUSD'
    )
    await expect(
      getKrakenValuationQuote('BTC-USD', 'USD')
    ).rejects.toBeInstanceOf(KrakenQuoteUnavailableError)
    await expect(getKrakenValuationQuote('BTC-AUD', 'USD')).rejects.toThrow(
      /currency/
    )
  })

  it.each([
    response([], 'BTC/AUD'),
    response([['0', '1', 1796990000]]),
    response([['NaN', '1', 1796990000]]),
    response([['1', '1', Number.NaN]]),
    response([['1', '1', now.getTime() / 1000 + 1]]),
    response([['1', '1', now.getTime() / 1000]], 'ETH/AUD'),
    response([
      ['1', '1', now.getTime() / 1000],
      ['2', '1', now.getTime() / 1000],
    ]),
  ])(
    'rejects invalid, mismatched, ambiguous or future trades',
    async (value) => {
      vi.mocked(fetch).mockResolvedValue(value as Response)
      await expect(
        getKrakenValuationQuote('BTC-AUD', 'AUD')
      ).rejects.toBeInstanceOf(KrakenQuoteUnavailableError)
    }
  )

  it('gates HTTP and API errors and propagates unexpected failures', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({ ok: false, status: 429 } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ error: ['unknown pair'], result: {} }),
      } as Response)
      .mockRejectedValueOnce(new Error('programming failure'))
    await expect(getKrakenValuationQuote('BTC-AUD', 'AUD')).rejects.toThrow(
      /429/
    )
    await expect(
      getKrakenValuationQuote('BTC-AUD', 'AUD')
    ).rejects.toBeInstanceOf(KrakenQuoteUnavailableError)
    await expect(getKrakenValuationQuote('BTC-AUD', 'AUD')).rejects.toThrow(
      'programming failure'
    )
    await expect(getKrakenValuationQuote('BTC-EUR', 'USD')).rejects.toThrow(
      /currency/
    )
  })

  it('handles malformed and interrupted response bodies without hiding unexpected errors', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => {
          throw new SyntaxError('invalid JSON')
        },
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => {
          throw new globalThis.DOMException('deadline', 'AbortError')
        },
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => {
          throw new Error('unexpected body failure')
        },
      } as Response)
    await expect(
      getKrakenValuationQuote('BTC-AUD', 'AUD')
    ).rejects.toBeInstanceOf(KrakenQuoteUnavailableError)
    await expect(
      getKrakenValuationQuote('BTC-AUD', 'AUD')
    ).rejects.toBeInstanceOf(KrakenQuoteUnavailableError)
    await expect(getKrakenValuationQuote('BTC-AUD', 'AUD')).rejects.toThrow(
      'unexpected body failure'
    )
  })

  it('does not send a request after the shared deadline expires', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(
      getKrakenValuationQuote('BTC-AUD', 'AUD', controller.signal)
    ).rejects.toThrow(/deadline/)
    expect(fetch).not.toHaveBeenCalled()
  })
})
