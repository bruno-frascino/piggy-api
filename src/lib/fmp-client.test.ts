import { beforeEach, describe, expect, it, vi } from 'vitest'

async function loadModule() {
  vi.resetModules()
  return import('./fmp-client.js')
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.stubEnv('FMP_API_KEY', 'test-key')
})

describe('searchSymbol', () => {
  it('throws when FMP_API_KEY is not configured', async () => {
    vi.stubEnv('FMP_API_KEY', '')
    const { searchSymbol, FmpUnavailableError } = await loadModule()

    await expect(searchSymbol('apple')).rejects.toBeInstanceOf(
      FmpUnavailableError
    )
  })

  it('maps raw symbol search items', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve([
            {
              symbol: 'AAPL',
              name: 'Apple Inc.',
              exchange: 'NASDAQ',
              currency: 'USD',
            },
          ]),
      })
    )
    const { searchSymbol } = await loadModule()

    const result = await searchSymbol('apple')

    expect(result).toEqual([
      {
        symbol: 'AAPL',
        name: 'Apple Inc.',
        exchange: 'NASDAQ',
        currency: 'USD',
      },
    ])
  })
})

describe('getQuotes', () => {
  it('maps batch quote fields and converts percentage changes to fractions', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve([
            {
              symbol: 'AAPL',
              price: 100,
              change: 2,
              changesPercentage: 2,
              currency: 'USD',
            },
          ]),
      })
    )
    const { getQuotes } = await loadModule()

    await expect(getQuotes(['AAPL'])).resolves.toEqual([
      {
        symbol: 'AAPL',
        price: 100,
        change: 2,
        changePercent: 0.02,
        currency: 'USD',
      },
    ])
  })
})
