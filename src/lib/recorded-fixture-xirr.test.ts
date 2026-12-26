import { describe, expect, it } from 'vitest'
import { calculateRecordedFixtureXirr } from './recorded-fixture-xirr.js'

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
