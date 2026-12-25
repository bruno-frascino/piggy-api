import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { findUniqueMock, upsertMock, mockHistorical, fmpHistoricalMock } =
  vi.hoisted(() => ({
    findUniqueMock: vi.fn(),
    upsertMock: vi.fn(),
    mockHistorical: vi.fn(),
    fmpHistoricalMock: vi.fn(),
  }))

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    fxRateCache: {
      findUnique: findUniqueMock,
      upsert: upsertMock,
    },
  },
}))

vi.mock('yahoo-finance2', () => {
  return {
    default: class MockYahooFinance {
      historical = mockHistorical
    },
  }
})

vi.mock('./optional/fmp-advanced-client.js', () => ({
  getHistoricalPrices: fmpHistoricalMock,
}))

const SAMPLE_CSV = [
  'F11.1  EXCHANGE RATES',
  'Title,A$1=USD,Trade-weighted Index May 1970 = 100,A$1=EUR',
  'Description,AUD/USD Exchange Rate,Australian Dollar Trade-weighted Index,AUD/EUR Exchange Rate',
  'Frequency,Daily,Daily,Daily',
  'Type,Indicative,Indicative,Indicative',
  'Units,USD,Index,EUR',
  '',
  'Source,WM/Reuters,RBA,RBA',
  'Publication date,24-Jul-2026,24-Jul-2026,24-Jul-2026',
  'Series ID,FXRUSD,FXRTWI,FXREUR',
  '03-Jan-2023,0.6828,61.40,0.6400',
  '04-Jan-2023,0.6809,61.50,0.6439',
].join('\n')

// `fx-rates.ts` caches the parsed RBA table in a module-level variable for an
// hour. Each test re-imports the module fresh (via resetModules) so that
// in-process cache never leaks between tests that need different fetch/Yahoo
// mock behaviour.
async function loadModule() {
  vi.resetModules()
  return import('./fx-rates.js')
}

beforeEach(() => {
  vi.clearAllMocks()
  fmpHistoricalMock.mockResolvedValue([])
  vi.unstubAllGlobals()
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.resolve(SAMPLE_CSV),
    })
  )
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('dated valuation RBA observations', () => {
  function rbaRows(...rows: string[]) {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        text: async () =>
          [
            'Units,USD,Index,EUR',
            'Series ID,FXRUSD,FXRTWI,FXREUR',
            ...rows,
          ].join('\n'),
      })
    )
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-23T06:00:00Z'))
  })

  it('returns the actual observation date and decimal inversion without touching the tax cache', async () => {
    rbaRows('20-Nov-2026,0.6666,62.1,0.56', '24-Nov-2026,0.99,62.1,0.8')
    findUniqueMock.mockResolvedValue({ rateToAud: 9, source: 'RBA' })
    const { getValuationFxObservationToAud } = await loadModule()
    const observation = await getValuationFxObservationToAud('USD', new Date())
    expect(observation).toMatchObject({
      source: 'RBA',
      observationDate: '2026-11-20',
      foreignUnitsPerAud: '0.6666',
      rateToAud: '1.500150015002',
      ageBusinessDays: 1,
      freshness: 'CURRENT',
      retrievedAt: '2026-11-23T06:00:00.000Z',
    })
    expect(findUniqueMock).not.toHaveBeenCalled()
    expect(upsertMock).not.toHaveBeenCalled()
    expect(fmpHistoricalMock).not.toHaveBeenCalled()
    expect(mockHistorical).not.toHaveBeenCalled()
  })

  it('preserves cached retrieval time and never relabels an old observation as today', async () => {
    rbaRows('20-Nov-2026,0.6666,62.1,0.56')
    const { getValuationFxObservationToAud } = await loadModule()
    const first = await getValuationFxObservationToAud('USD', new Date())
    vi.setSystemTime(new Date('2026-11-23T06:30:00Z'))
    const second = await getValuationFxObservationToAud('USD', new Date())
    expect(second.retrievedAt).toBe(first.retrievedAt)
    expect(second.observationDate).toBe('2026-11-20')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['18-Nov-2026', 3, 'CURRENT'],
    ['17-Nov-2026', 4, 'STALE'],
  ])(
    'checks the three-business-day threshold for %s',
    async (date, age, freshness) => {
      rbaRows(`${date},0.6666,62.1,0.56`)
      const { getValuationFxObservationToAud } = await loadModule()
      expect(
        await getValuationFxObservationToAud('USD', new Date())
      ).toMatchObject({
        ageBusinessDays: age,
        freshness,
      })
    }
  )

  it.each([
    ['2026-11-22T23:30:00Z', '20-Nov-2026', '23-Nov-2026', '2026-11-20'],
    ['2026-07-19T23:30:00Z', '17-Jul-2026', '20-Jul-2026', '2026-07-17'],
  ])(
    'excludes pre-fixing data across UTC/Sydney dates and DST at %s',
    async (now, previous, today, expected) => {
      vi.setSystemTime(new Date(now))
      rbaRows(`${previous},0.6666,62.1,0.56`, `${today},0.75,62.1,0.57`)
      const { getValuationFxObservationToAud } = await loadModule()
      expect(
        (await getValuationFxObservationToAud('USD', new Date()))
          .observationDate
      ).toBe(expected)
    }
  )

  it('accepts a verified same-day observation at the Sydney fixing boundary', async () => {
    vi.setSystemTime(new Date('2026-11-23T05:00:00Z'))
    rbaRows('23-Nov-2026,0.6666,62.1,0.56')
    const { getValuationFxObservationToAud } = await loadModule()
    expect(
      await getValuationFxObservationToAud('USD', new Date())
    ).toMatchObject({
      observationDate: '2026-11-23',
      ageBusinessDays: 0,
      freshness: 'CURRENT',
    })
  })

  it('does not turn an unrepresentable inverse into a zero FX rate', async () => {
    rbaRows('20-Nov-2026,999999999999999999,62.1,0.56')
    const { getValuationFxObservationToAud } = await loadModule()
    await expect(
      getValuationFxObservationToAud('USD', new Date())
    ).rejects.toThrow(/positive valuation rate/)
  })

  it('marks observation ranges outside verified holiday coverage unavailable', async () => {
    vi.setSystemTime(new Date('2028-01-03T06:00:00Z'))
    rbaRows('31-Dec-2027,0.6666,62.1,0.56')
    const { getValuationFxObservationToAud } = await loadModule()
    expect(
      await getValuationFxObservationToAud('USD', new Date())
    ).toMatchObject({
      freshness: 'CALENDAR_UNAVAILABLE',
      ageBusinessDays: null,
    })
  })

  it.each(['0', '-1', 'NaN', 'Infinity', ''])(
    'does not accept invalid observed rates: %s',
    async (rate) => {
      rbaRows(`20-Nov-2026,${rate},62.1,0.56`)
      const { getValuationFxObservationToAud } = await loadModule()
      await expect(
        getValuationFxObservationToAud('USD', new Date())
      ).rejects.toThrow(/No valid dated RBA observation/)
    }
  )

  it('retains stale observation metadata even beyond the tax helper lookback window', async () => {
    rbaRows('09-Nov-2026,0.6666,62.1,0.56')
    const { getValuationFxObservationToAud } = await loadModule()
    expect(
      await getValuationFxObservationToAud('USD', new Date())
    ).toMatchObject({
      observationDate: '2026-11-09',
      ageBusinessDays: 10,
      freshness: 'STALE',
    })
  })

  it('reports provider and currency unavailability rather than falling back to undated rates', async () => {
    rbaRows('20-Nov-2026,0.6666,62.1,0.56')
    const { getValuationFxObservationToAud, ValuationFxUnavailableError } =
      await loadModule()
    await expect(
      getValuationFxObservationToAud('BRL', new Date())
    ).rejects.toBeInstanceOf(ValuationFxUnavailableError)
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('timeout')))
    const fresh = await loadModule()
    await expect(
      fresh.getValuationFxObservationToAud('USD', new Date())
    ).rejects.toBeInstanceOf(fresh.ValuationFxUnavailableError)
    expect(mockHistorical).not.toHaveBeenCalled()
    expect(fmpHistoricalMock).not.toHaveBeenCalled()
  })

  it.each([
    'Units,USD,Index,EUR\nSeries ID,FXREUR,FXRTWI,FXRUSD\n20-Nov-2026,0.6666,62.1,0.56',
    'Units,USD,USD,EUR\nSeries ID,FXRUSD,FXRUSD,FXREUR\n20-Nov-2026,0.6666,62.1,0.56',
    'Units,USD,Index,EUR\nSeries ID,FXRUSD,FXRTWI,FXREUR\n20-Nov-2026,0.6666,62.1',
    'Units,USD,Index,EUR\nSeries ID,FXRUSD,FXRTWI,FXREUR\n20-Nov-2026,0.6666,62.1,0.56\n20-Nov-2026,0.9,62.1,0.56',
  ])(
    'rejects ambiguous currency identity or malformed observation rows',
    async (csv) => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({ ok: true, text: async () => csv })
      )
      const { getValuationFxObservationToAud, ValuationFxUnavailableError } =
        await loadModule()
      await expect(
        getValuationFxObservationToAud('USD', new Date())
      ).rejects.toBeInstanceOf(ValuationFxUnavailableError)
    }
  )
})

describe('getHistoricalFxRateToAud', () => {
  it('returns rate 1 for AUD without touching cache or network', async () => {
    const { getHistoricalFxRateToAud } = await loadModule()

    const result = await getHistoricalFxRateToAud('AUD', new Date('2023-01-03'))
    expect(result).toEqual({ rate: 1, source: 'RBA' })
    expect(findUniqueMock).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('returns the cached rate when present, without re-fetching', async () => {
    const { getHistoricalFxRateToAud } = await loadModule()
    findUniqueMock.mockResolvedValue({
      rateToAud: 1.4646,
      source: 'RBA',
    })

    const result = await getHistoricalFxRateToAud('USD', new Date('2023-01-03'))

    expect(result).toEqual({ rate: 1.4646, source: 'RBA' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('parses the RBA CSV, inverts the rate, and caches the result on a cache miss', async () => {
    const { getHistoricalFxRateToAud } = await loadModule()
    findUniqueMock.mockResolvedValue(null)

    const result = await getHistoricalFxRateToAud('USD', new Date('2023-01-03'))

    expect(result.source).toBe('RBA')
    expect(result.rate).toBeCloseTo(1 / 0.6828, 6)
    expect(upsertMock).toHaveBeenCalledTimes(1)
    expect(upsertMock.mock.calls[0][0].create).toMatchObject({
      currency: 'USD',
      source: 'RBA',
    })
  })

  it('walks back to the nearest earlier published day when the exact date is missing', async () => {
    const { getHistoricalFxRateToAud } = await loadModule()
    findUniqueMock.mockResolvedValue(null)

    // 5th Jan has no row in the sample CSV — should fall back to 4th Jan.
    const result = await getHistoricalFxRateToAud('USD', new Date('2023-01-05'))

    expect(result.source).toBe('RBA')
    expect(result.rate).toBeCloseTo(1 / 0.6809, 6)
  })

  it('falls back to Yahoo Finance when RBA fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
    const { getHistoricalFxRateToAud } = await loadModule()
    findUniqueMock.mockResolvedValue(null)
    mockHistorical.mockResolvedValue([
      { date: new Date('2023-01-03'), close: 0.68 },
    ])

    const result = await getHistoricalFxRateToAud('USD', new Date('2023-01-03'))

    expect(result.source).toBe('YAHOO_FALLBACK')
    expect(result.rate).toBeCloseTo(1 / 0.68, 6)
    expect(upsertMock).toHaveBeenCalledTimes(1)
  })

  it('uses FMP before Yahoo Finance when RBA fetch fails', async () => {
    vi.stubEnv('FMP_ADVANCED_FEATURES_ENABLED', 'true')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
    const { getHistoricalFxRateToAud } = await loadModule()
    findUniqueMock.mockResolvedValue(null)
    fmpHistoricalMock.mockResolvedValue([
      { date: '2023-01-03', close: 0.67, low: null },
    ])

    const result = await getHistoricalFxRateToAud('USD', new Date('2023-01-03'))

    expect(result.source).toBe('FMP_FALLBACK')
    expect(result.rate).toBeCloseTo(1 / 0.67, 6)
    expect(mockHistorical).not.toHaveBeenCalled()
  })

  it('throws when neither RBA nor Yahoo can resolve a rate', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
    const { getHistoricalFxRateToAud } = await loadModule()
    findUniqueMock.mockResolvedValue(null)
    mockHistorical.mockResolvedValue([])

    await expect(
      getHistoricalFxRateToAud('USD', new Date('2023-01-03'))
    ).rejects.toThrow(/Unable to resolve historical FX rate/)
  })
})
