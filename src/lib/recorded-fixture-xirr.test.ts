import { describe, expect, it } from 'vitest'
import { calculateRecordedFixtureXirr } from './recorded-fixture-xirr.js'
import { RBA_CALENDAR_VERSION } from './rba-publication-calendar.js'

function snapshot() {
  return {
    valuationStatus: 'AVAILABLE' as const,
    opening: {
      status: 'AVAILABLE' as const,
      date: '2025-01-01',
      totalValueAud: '1000',
    },
    closing: {
      status: 'AVAILABLE' as const,
      date: '2026-01-01',
      totalValueAud: '1600',
    },
    period: {
      fromDate: '2025-01-01',
      toDate: '2026-01-01',
      flows: {
        events: [
          { effectiveDate: '2026-01-01', currency: 'AUD', amount: '500' },
        ],
      },
    },
  }
}

const fx = {
  date: '2026-10-02',
  observation: {
    currency: 'USD',
    source: 'RBA' as const,
    sourceUrl: 'https://example.test/rba',
    observationDate: '2026-10-02',
    retrievedAt: '2026-10-02T06:00:00Z',
    foreignUnitsPerAud: '0.5',
    rateToAud: '2',
    calendarVersion: RBA_CALENDAR_VERSION,
  },
}
const now = new Date('2026-10-10T00:00:00Z')

describe('recorded fixture XIRR', () => {
  it('uses the closing-day recorded AUD flow once and retains fixture provenance', () => {
    expect(calculateRecordedFixtureXirr(snapshot())).toMatchObject({
      methodology: 'recorded-fixture-xirr-v1',
      inputVerification: 'CALLER_ASSERTED',
      reportingCurrency: 'AUD',
      status: 'AVAILABLE',
      value: '0.100000000000',
    })
  })

  it('passes signed withdrawals and the supported maximum number of flows to the solver', () => {
    const input = snapshot()
    input.closing.totalValueAud = '600'
    input.period.flows.events[0].amount = '-500'
    expect(calculateRecordedFixtureXirr(input)).toMatchObject({
      status: 'AVAILABLE',
      value: '0.100000000000',
    })
    input.closing.totalValueAud = '1100'
    input.period.flows.events = Array.from({ length: 100 }, () => ({
      effectiveDate: '2026-01-01',
      currency: 'AUD',
      amount: '1',
    }))
    expect(calculateRecordedFixtureXirr(input)).toMatchObject({
      status: 'AVAILABLE',
      value: '0.000000000000',
    })
  })

  it('reports a missing valuation or non-AUD flow without calculating a partial return', () => {
    const input = snapshot()
    expect(
      calculateRecordedFixtureXirr({
        ...input,
        valuationStatus: 'UNAVAILABLE',
        closing: { date: input.closing.date, status: 'UNAVAILABLE' },
      })
    ).toMatchObject({
      status: 'UNAVAILABLE',
      reason: 'BOUNDARY_VALUATION_UNAVAILABLE',
    })
    input.period.flows.events.push({
      effectiveDate: '2026-01-01',
      currency: 'USD',
      amount: '-1',
    })
    const result = calculateRecordedFixtureXirr(input)
    expect(result).toMatchObject({
      status: 'UNAVAILABLE',
      reason: 'NON_AUD_FLOW',
    })
    expect(result).not.toHaveProperty('value')
  })

  it('does not round values outside the solver precision or skip excess flows', () => {
    const input = snapshot()
    input.opening.totalValueAud = '100000000000000000000000000'
    expect(calculateRecordedFixtureXirr(input)).toMatchObject({
      status: 'UNAVAILABLE',
      reason: 'AMOUNT_OUT_OF_RANGE',
    })
    input.opening.totalValueAud = '1000'
    input.period.flows.events[0].amount = '0.0000000000001'
    expect(calculateRecordedFixtureXirr(input)).toMatchObject({
      status: 'UNAVAILABLE',
      reason: 'AMOUNT_OUT_OF_RANGE',
    })
    input.period.flows.events = Array.from({ length: 101 }, () => ({
      effectiveDate: '2026-01-01',
      currency: 'AUD',
      amount: '1',
    }))
    expect(calculateRecordedFixtureXirr(input)).toMatchObject({
      status: 'UNAVAILABLE',
      reason: 'TOO_MANY_FLOWS',
    })
  })

  it('converts a dated foreign fixture flow with retained asserted FX provenance', () => {
    const input = snapshot()
    input.opening.date = input.period.fromDate = '2026-01-01'
    input.closing.date = input.period.toDate = '2026-10-03'
    input.closing.totalValueAud = '1100'
    input.period.flows.events = [
      { effectiveDate: '2026-10-02', currency: 'USD', amount: '50' },
    ]
    expect(
      calculateRecordedFixtureXirr(input, { fx: [fx], now })
    ).toMatchObject({
      status: 'AVAILABLE',
      inputVerification: 'CALLER_ASSERTED',
      value: '0.000000000000',
      convertedFlows: [
        {
          effectiveDate: '2026-10-02',
          currency: 'USD',
          amount: '50',
          amountAud: '100.000000000000',
          observation: fx.observation,
          ageBusinessDays: 0,
        },
      ],
    })
  })

  it.each([
    ['missing', [], 'FX_MISSING'],
    [
      'stale',
      [
        {
          ...fx,
          observation: { ...fx.observation, observationDate: '2026-09-25' },
        },
      ],
      'FX_STALE',
    ],
    [
      'future',
      [
        {
          ...fx,
          observation: { ...fx.observation, observationDate: '2026-10-03' },
        },
      ],
      'FX_UNSUPPORTED',
    ],
    [
      'wrong inversion',
      [{ ...fx, observation: { ...fx.observation, rateToAud: '3' } }],
      'FX_UNSUPPORTED',
    ],
    [
      'unknown calendar',
      [{ ...fx, observation: { ...fx.observation, calendarVersion: 'other' } }],
      'FX_UNSUPPORTED',
    ],
  ] as const)(
    'does not calculate with %s foreign FX',
    (_label, observations, code) => {
      const input = snapshot()
      input.opening.date = input.period.fromDate = '2026-01-01'
      input.closing.date = input.period.toDate = '2026-10-03'
      input.period.flows.events = [
        { effectiveDate: '2026-10-02', currency: 'USD', amount: '50' },
      ]
      const result = calculateRecordedFixtureXirr(input, {
        fx: [...observations],
        now,
      })
      expect(result).toMatchObject({
        status: 'UNAVAILABLE',
        reason: 'FX_UNAVAILABLE',
        issues: [{ index: 0, code }],
      })
      expect(result).not.toHaveProperty('value')
    }
  )

  it('rounds each positive and negative foreign flow half-up to 12 places', () => {
    const input = snapshot()
    input.opening.date = input.period.fromDate = '2026-01-01'
    input.closing.date = input.period.toDate = '2026-10-03'
    input.closing.totalValueAud = '1000'
    input.period.flows.events = [
      {
        effectiveDate: '2026-10-02',
        currency: 'USD',
        amount: '0.000000000001',
      },
      {
        effectiveDate: '2026-10-02',
        currency: 'USD',
        amount: '-0.000000000001',
      },
    ]
    const half = {
      ...fx,
      observation: {
        ...fx.observation,
        foreignUnitsPerAud: '2',
        rateToAud: '0.5',
      },
    }
    expect(
      calculateRecordedFixtureXirr(input, { fx: [half], now })
    ).toMatchObject({
      status: 'AVAILABLE',
      value: '0.000000000000',
      convertedFlows: [
        { amountAud: '0.000000000001' },
        { amountAud: '-0.000000000001' },
      ],
    })
  })

  it('rejects duplicate or invalid FX observation identities', () => {
    const input = snapshot()
    expect(() =>
      calculateRecordedFixtureXirr(input, { fx: [fx, fx], now })
    ).toThrow('duplicate keys')
    expect(() =>
      calculateRecordedFixtureXirr(input, {
        fx: [{ ...fx, observation: { ...fx.observation, currency: 'AUD' } }],
        now,
      })
    ).toThrow('identity')
  })

  it('retains the rejected FX observation without returning a partial value', () => {
    const input = snapshot()
    input.opening.date = input.period.fromDate = '2026-01-01'
    input.closing.date = input.period.toDate = '2026-10-03'
    input.period.flows.events = [
      { effectiveDate: '2026-10-02', currency: 'USD', amount: '50' },
    ]
    const stale = {
      ...fx,
      observation: { ...fx.observation, observationDate: '2026-09-25' },
    }
    const result = calculateRecordedFixtureXirr(input, { fx: [stale], now })
    expect(result).toMatchObject({
      status: 'UNAVAILABLE',
      issues: [
        {
          index: 0,
          code: 'FX_STALE',
          date: '2026-10-02',
          currency: 'USD',
          observation: stale.observation,
          ageBusinessDays: 5,
        },
      ],
    })
    expect(result).not.toHaveProperty('value')
    expect(result).not.toHaveProperty('convertedFlows')
  })

  it('propagates unavailable mathematical results and rejects inconsistent boundaries', () => {
    const input = snapshot()
    input.closing.totalValueAud = '500'
    expect(calculateRecordedFixtureXirr(input)).toMatchObject({
      status: 'UNAVAILABLE',
      reason: 'INSUFFICIENT_SIGN_CHANGE',
    })
    expect(() =>
      calculateRecordedFixtureXirr({
        ...input,
        closing: { ...input.closing, date: '2026-01-02' },
      })
    ).toThrow('boundary identity')
    expect(() =>
      calculateRecordedFixtureXirr({
        ...input,
        valuationStatus: 'UNAVAILABLE',
      })
    ).toThrow('boundary identity')
    input.period.flows.events[0].effectiveDate = '2025-01-01'
    expect(() => calculateRecordedFixtureXirr(input)).toThrow(
      'ordered within the period'
    )
  })
})
