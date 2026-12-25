import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

async function loadModule() {
  vi.resetModules()
  return import('./fmp-advanced-client.js')
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.stubEnv('FMP_API_KEY', 'test-key')
  vi.stubEnv('FMP_ADVANCED_FEATURES_ENABLED', 'true')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('optional FMP advanced market data', () => {
  it('does not make paid-endpoint requests unless explicitly enabled', async () => {
    vi.stubEnv('FMP_ADVANCED_FEATURES_ENABLED', 'false')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { screenStocks } = await loadModule()

    await expect(screenStocks({})).rejects.toThrow(
      'FMP advanced market data is disabled'
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('maps fundamental screener results when enabled', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve([
          {
            symbol: 'AAPL',
            companyName: 'Apple Inc.',
            marketCap: 1000,
            sector: 'Technology',
            industry: 'Electronics',
            price: 100,
            lastAnnualDividend: 1,
            exchangeShortName: 'NASDAQ',
            country: 'US',
            isEtf: false,
          },
        ]),
    })
    vi.stubGlobal('fetch', fetchMock)
    const { screenStocks } = await loadModule()

    await expect(
      screenStocks({ marketCapMoreThan: 10, sector: 'Technology' })
    ).resolves.toMatchObject([
      { symbol: 'AAPL', exchange: 'NASDAQ', marketCap: 1000 },
    ])

    const url = new URL(fetchMock.mock.calls[0][0] as string)
    expect(url.pathname).toBe('/stable/company-screener')
    expect(url.searchParams.get('apikey')).toBe('test-key')
  })

  it('maps historical price bars and dividend calendar results when enabled', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            historical: [{ date: '2026-08-14', high: 101, low: 98, close: 99 }],
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve([
            {
              symbol: 'AAPL',
              date: '2026-08-20',
              paymentDate: '2026-09-10',
              dividend: 0.26,
              yield: 0.5,
              frequency: 'Quarterly',
            },
          ]),
      })
    vi.stubGlobal('fetch', fetchMock)
    const { getHistoricalPrices, getDividendsCalendar } = await loadModule()

    await expect(
      getHistoricalPrices('AAPL', '2026-08-01', '2026-08-17')
    ).resolves.toEqual([{ date: '2026-08-14', high: 101, low: 98, close: 99 }])
    await expect(
      getDividendsCalendar('2026-08-01', '2026-09-01')
    ).resolves.toEqual([
      {
        symbol: 'AAPL',
        exDate: '2026-08-20',
        paymentDate: '2026-09-10',
        dividend: 0.26,
        yield: 0.5,
        frequency: 'Quarterly',
      },
    ])
  })
})
