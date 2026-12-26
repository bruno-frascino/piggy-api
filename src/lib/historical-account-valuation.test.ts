import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HistoricalAccountInventory } from './historical-account-inventory.js'
import {
  assessHistoricalValuationFx,
  calculateHistoricalAccountValuation,
  type HistoricalFxObservation,
  type HistoricalPriceObservation,
  type HistoricalValuationInputs,
} from './historical-account-valuation.js'
import { RBA_CALENDAR_VERSION } from './rba-publication-calendar.js'

const inventory: HistoricalAccountInventory = {
  accountId: 'account',
  date: '2026-10-06',
  boundary: 'END_OF_DAY',
  timezone: 'Australia/Sydney',
  sourceFingerprint: 'fingerprint',
  openingStatementId: 'opening',
  auditNumber: 3,
  cash: [
    { currency: 'AUD', amount: '100', netExternalContribution: '50' },
    { currency: 'USD', amount: '10', netExternalContribution: '0' },
  ],
  holdings: [
    {
      assetId: 'asset',
      symbol: 'AAA',
      assetType: 'EQUITY',
      exchangeCode: 'NASDAQ',
      currency: 'USD',
      quantity: '2.5',
      positionCount: 1,
    },
  ],
}
const price: HistoricalPriceObservation = {
  assetId: 'asset',
  symbol: 'AAA',
  assetType: 'EQUITY',
  exchangeCode: 'NASDAQ',
  currency: 'USD',
  price: '12.5',
  source: 'fixture',
  sourceUrl: 'https://example.test/price',
  observationDate: '2026-10-06',
  observedAt: '2026-10-06T05:00:00Z',
  retrievedAt: '2026-10-07T01:00:00Z',
  priceKind: 'SESSION_CLOSE',
  priceBasis: 'UNADJUSTED',
  freshness: 'CURRENT',
}
const fx: HistoricalFxObservation = {
  currency: 'USD',
  source: 'RBA',
  sourceUrl: 'https://example.test/rba',
  observationDate: '2026-10-02',
  retrievedAt: '2026-10-07T01:00:00Z',
  foreignUnitsPerAud: '0.5',
  rateToAud: '2.000000000000',
  calendarVersion: RBA_CALENDAR_VERSION,
}
const inputs: HistoricalValuationInputs = { prices: [price], fx: [fx] }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-23T01:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('historical account valuation calculation', () => {
  it('assesses FX for the requested currency and completed date', () => {
    const now = new Date('2026-11-23T01:00:00Z')
    expect(
      assessHistoricalValuationFx('USD', '2026-10-06', fx, now)
    ).toMatchObject({
      rateToAud: '2.000000000000',
      problem: null,
    })
    expect(
      assessHistoricalValuationFx('EUR', '2026-10-06', fx, now)
    ).toMatchObject({ rateToAud: null, problem: 'FX_UNSUPPORTED' })
    expect(() =>
      assessHistoricalValuationFx('USD', '2026-11-23', fx, now)
    ).toThrow('completed Sydney day')
  })

  it('loads the calculation without initializing the inventory reader', async () => {
    vi.resetModules()
    vi.doMock('./historical-account-inventory.js', () => {
      throw new Error('Inventory reader should not load for calculations')
    })
    try {
      const { calculateHistoricalAccountValuation: calculate } =
        await import('./historical-account-valuation.js')
      expect(calculate(inventory, inputs).totalValueAud).toBe('182.5')
    } finally {
      vi.doUnmock('./historical-account-inventory.js')
      vi.resetModules()
    }
  })

  it('combines dated holdings and cash with verified input identities and provenance', () => {
    const result = calculateHistoricalAccountValuation(inventory, inputs)
    expect(result).toMatchObject({
      accountId: 'account',
      date: '2026-10-06',
      sourceFingerprint: 'fingerprint',
      openingStatementId: 'opening',
      auditNumber: 3,
      reportingCurrency: 'AUD',
      inputVerification: 'CALLER_ASSERTED',
      completeness: 'COMPLETE',
      holdings: [
        {
          valueAud: '62.500000000000',
          priceObservation: price,
          fx: { observation: fx, ageBusinessDays: 1 },
        },
      ],
      cash: [
        { currency: 'AUD', valueAud: '100.000000000000' },
        { currency: 'USD', valueAud: '20.000000000000' },
      ],
      totalHoldingsAud: '62.5',
      totalCashAud: '120',
      totalValueAud: '182.5',
      issues: [],
    })
  })

  it('does not need prices after a full sale or count sale proceeds twice', () => {
    const result = calculateHistoricalAccountValuation(
      {
        ...inventory,
        holdings: [],
        cash: [
          { currency: 'AUD', amount: '269', netExternalContribution: '50' },
        ],
      },
      { prices: [], fx: [] }
    )
    expect(result).toMatchObject({
      completeness: 'COMPLETE',
      totalHoldingsAud: '0',
      totalCashAud: '269',
      totalValueAud: '269',
    })
  })

  it('preserves precision for large bounded quantities and prices', () => {
    const quantity = '9999999999999999.999999999999'
    const unitPrice = '99999999999999999999999999.999999999999'
    const q = BigInt(quantity.replace('.', ''))
    const p = BigInt(unitPrice.replace('.', ''))
    const scale = 10n ** 12n
    const scaled = ((q * p + scale / 2n) / scale).toString().padStart(13, '0')
    const expected = `${scaled.slice(0, -12)}.${scaled.slice(-12)}`
    const result = calculateHistoricalAccountValuation(
      {
        ...inventory,
        cash: [],
        holdings: [{ ...inventory.holdings[0], currency: 'AUD', quantity }],
      },
      {
        prices: [{ ...price, currency: 'AUD', price: unitPrice }],
        fx: [],
      }
    )
    expect(result.holdings[0].valueAud).toBe(expected)
  })

  it('uses split-adjusted historical quantities with unadjusted prices only once', () => {
    const asxHolding = {
      ...inventory.holdings[0],
      currency: 'AUD',
      exchangeCode: 'ASX',
    }
    const asxPrice = {
      ...price,
      currency: 'AUD',
      exchangeCode: 'ASX',
    }
    const before = calculateHistoricalAccountValuation(
      { ...inventory, cash: [], holdings: [{ ...asxHolding, quantity: '2' }] },
      { prices: [{ ...asxPrice, price: '100' }], fx: [] }
    )
    const after = calculateHistoricalAccountValuation(
      { ...inventory, cash: [], holdings: [{ ...asxHolding, quantity: '4' }] },
      { prices: [{ ...asxPrice, price: '50' }], fx: [] }
    )
    expect(before.totalValueAud).toBe('200')
    expect(after.totalValueAud).toBe('200')
  })

  it('keeps missing price or FX separate and does not invent an account total', () => {
    const result = calculateHistoricalAccountValuation(inventory, {
      prices: [],
      fx: [],
    })
    expect(result).toMatchObject({
      completeness: 'INCOMPLETE',
      totalHoldingsAud: null,
      totalCashAud: null,
      totalValueAud: null,
      issues: [
        { code: 'PRICE_MISSING', sourceId: 'asset' },
        { code: 'FX_MISSING', sourceId: 'asset' },
        { code: 'FX_MISSING', sourceId: 'cash:USD' },
      ],
    })
  })

  it.each([
    ['adjusted price', { priceBasis: 'ADJUSTED' }, 'PRICE_UNSUPPORTED'],
    ['unknown price basis', { priceBasis: 'UNKNOWN' }, 'PRICE_UNSUPPORTED'],
    ['different symbol', { symbol: 'OTHER' }, 'PRICE_UNSUPPORTED'],
    ['different exchange', { exchangeCode: 'NYSE' }, 'PRICE_UNSUPPORTED'],
    ['different asset type', { assetType: 'ETF' }, 'PRICE_UNSUPPORTED'],
    ['different currency', { currency: 'AUD' }, 'PRICE_UNSUPPORTED'],
    ['future date', { observationDate: '2026-10-07' }, 'PRICE_UNSUPPORTED'],
    ['invalid price', { price: '0' }, 'PRICE_UNSUPPORTED'],
    ['unknown freshness', { freshness: 'UNSUPPORTED' }, 'PRICE_UNSUPPORTED'],
    [
      'previous day',
      {
        observationDate: '2026-10-05',
        observedAt: '2026-10-05T05:00:00Z',
      },
      'PRICE_STALE',
    ],
    [
      'timestamp outside valuation day',
      { observedAt: '2026-10-07T05:00:00Z' },
      'PRICE_UNSUPPORTED',
    ],
    [
      'unqualified timestamp',
      { observedAt: '2026-10-06T16:00:00' },
      'PRICE_UNSUPPORTED',
    ],
    [
      'retrieval before observation',
      { retrievedAt: '2026-10-06T04:00:00Z' },
      'PRICE_UNSUPPORTED',
    ],
    ['stale observation', { freshness: 'STALE' }, 'PRICE_STALE'],
  ] as const)(
    'rejects %s without discarding its provenance',
    (_label, change, code) => {
      const rejected = { ...price, ...change }
      const result = calculateHistoricalAccountValuation(inventory, {
        ...inputs,
        prices: [rejected],
      })
      expect(result.completeness).toBe('INCOMPLETE')
      expect(result.holdings[0]).toMatchObject({
        price: null,
        priceObservation: rejected,
        valueAud: null,
      })
      expect(result.issues).toContainEqual({ code, sourceId: 'asset' })
      expect(result.totalValueAud).toBeNull()
    }
  )

  it.each([
    ['stale', { observationDate: '2026-09-29' }, 'FX_STALE'],
    ['weekend date', { observationDate: '2026-10-04' }, 'FX_UNSUPPORTED'],
    ['future date', { observationDate: '2026-10-07' }, 'FX_UNSUPPORTED'],
    ['incorrect inversion', { rateToAud: '3' }, 'FX_UNSUPPORTED'],
    [
      'unknown calendar version',
      { calendarVersion: 'other' },
      'FX_UNSUPPORTED',
    ],
    ['invalid rate', { foreignUnitsPerAud: '0' }, 'FX_UNSUPPORTED'],
    [
      'retrieval before Sydney publication time',
      { retrievedAt: '2026-10-02T03:00:00Z' },
      'FX_UNSUPPORTED',
    ],
  ] as const)('does not use %s FX', (_label, change, code) => {
    const result = calculateHistoricalAccountValuation(inventory, {
      ...inputs,
      fx: [{ ...fx, ...change }],
    })
    expect(result.issues).toContainEqual({ code, sourceId: 'asset' })
    expect(result.issues).toContainEqual({ code, sourceId: 'cash:USD' })
    expect(result.totalValueAud).toBeNull()
  })

  it('fails closed outside the verified RBA calendar', () => {
    const result = calculateHistoricalAccountValuation(
      { ...inventory, date: '2025-12-31', holdings: [] },
      { prices: [], fx: [{ ...fx, observationDate: '2025-12-31' }] }
    )
    expect(result.issues).toContainEqual({
      code: 'FX_CALENDAR_UNAVAILABLE',
      sourceId: 'cash:USD',
    })
  })

  it('accepts three RBA business days but rejects four', () => {
    const three = calculateHistoricalAccountValuation(
      { ...inventory, date: '2026-10-08', holdings: [] },
      { prices: [], fx: [fx] }
    )
    const four = calculateHistoricalAccountValuation(
      { ...inventory, date: '2026-10-09', holdings: [] },
      { prices: [], fx: [fx] }
    )
    expect(three.cash[1].fx.ageBusinessDays).toBe(3)
    expect(three.totalValueAud).toBe('120')
    expect(four.cash[1].fx.ageBusinessDays).toBe(4)
    expect(four.issues).toContainEqual({
      code: 'FX_STALE',
      sourceId: 'cash:USD',
    })
  })

  it('accepts a same-day RBA observation at the publication boundary', () => {
    const result = calculateHistoricalAccountValuation(inventory, {
      ...inputs,
      fx: [{ ...fx, retrievedAt: '2026-10-02T06:00:00Z' }],
    })
    expect(result.completeness).toBe('COMPLETE')
    expect(result.totalValueAud).toBe('182.5')
  })

  it('rejects duplicate inputs, invalid inventory and incomplete days', () => {
    expect(() =>
      calculateHistoricalAccountValuation(inventory, {
        ...inputs,
        prices: [price, price],
      })
    ).toThrow(/duplicate/)
    expect(() =>
      calculateHistoricalAccountValuation(
        { ...inventory, cash: [...inventory.cash, inventory.cash[0]] },
        inputs
      )
    ).toThrow(/duplicate/)
    expect(() =>
      calculateHistoricalAccountValuation(
        { ...inventory, auditNumber: -1 },
        inputs
      )
    ).toThrow(/identity/)
    expect(() =>
      calculateHistoricalAccountValuation(
        { ...inventory, cash: [{ ...inventory.cash[0], amount: '-1' }] },
        inputs
      )
    ).toThrow(/cash balance/)
    expect(() =>
      calculateHistoricalAccountValuation(
        { ...inventory, date: '2026-11-23' },
        inputs
      )
    ).toThrow(/completed Sydney day/)
  })
})
