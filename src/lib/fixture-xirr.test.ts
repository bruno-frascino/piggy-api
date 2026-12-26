import { describe, expect, it } from 'vitest'
import { calculateFixtureXirr } from './fixture-xirr.js'

const input = {
  opening: { date: '2025-01-01', valueAud: '1000' },
  closing: { date: '2026-01-01', valueAud: '1100' },
  flows: [],
  sourceCompleteness: 'COMPLETE' as const,
}

describe('fixture-only ACT/365 XIRR', () => {
  it('calculates a one-year annualised return with explicit provenance', () => {
    expect(calculateFixtureXirr(input)).toEqual({
      methodology: 'fixture-xirr-act365-bisection-v1',
      inputVerification: 'CALLER_ASSERTED',
      reportingCurrency: 'AUD',
      period: { from: '2025-01-01', to: '2026-01-01' },
      status: 'AVAILABLE',
      value: '0.100000000000',
    })
  })

  it('handles a zero return and a negative return above -100%', () => {
    expect(
      calculateFixtureXirr({
        ...input,
        closing: { ...input.closing, valueAud: '1000' },
      })
    ).toMatchObject({ status: 'AVAILABLE', value: '0.000000000000' })
    expect(
      calculateFixtureXirr({
        ...input,
        closing: { ...input.closing, valueAud: '900' },
      })
    ).toMatchObject({ status: 'AVAILABLE', value: '-0.100000000000' })
  })

  it('uses investor-perspective contributions and withdrawals', () => {
    expect(
      calculateFixtureXirr({
        ...input,
        closing: { date: '2027-01-01', valueAud: '2310' },
        flows: [{ date: '2026-01-01', externalFlowAud: '1000' }],
      })
    ).toMatchObject({ status: 'AVAILABLE', value: '0.100000000000' })
    expect(
      calculateFixtureXirr({
        ...input,
        closing: { date: '2027-01-01', valueAud: '660' },
        flows: [{ date: '2026-01-01', externalFlowAud: '-500' }],
      })
    ).toMatchObject({ status: 'AVAILABLE', value: '0.100000000000' })
  })

  it('combines same-day flows before determining sign changes', () => {
    expect(
      calculateFixtureXirr({
        ...input,
        closing: { date: '2027-01-01', valueAud: '1210' },
        flows: [
          { date: '2026-01-01', externalFlowAud: '-500' },
          { date: '2026-01-01', externalFlowAud: '500' },
        ],
      })
    ).toMatchObject({ status: 'AVAILABLE', value: '0.100000000000' })
  })

  it('nets closing-day contributions and withdrawals against the closing valuation', () => {
    for (const [closing, flow] of [
      ['1600', '500'],
      ['600', '-500'],
    ]) {
      expect(
        calculateFixtureXirr({
          ...input,
          closing: { ...input.closing, valueAud: closing },
          flows: [{ date: input.closing.date, externalFlowAud: flow }],
        })
      ).toMatchObject({ status: 'AVAILABLE', value: '0.100000000000' })
    }
    expect(
      calculateFixtureXirr({
        ...input,
        closing: { ...input.closing, valueAud: '500' },
        flows: [{ date: input.closing.date, externalFlowAud: '500' }],
      })
    ).toMatchObject({
      status: 'UNAVAILABLE',
      reason: 'INSUFFICIENT_SIGN_CHANGE',
    })
    expect(
      calculateFixtureXirr({
        ...input,
        flows: [{ date: input.closing.date, externalFlowAud: null }],
      })
    ).toMatchObject({ status: 'UNAVAILABLE', reason: 'MISSING_INPUT' })
  })

  it('uses actual days over a fixed 365-day year, including leap days', () => {
    expect(
      calculateFixtureXirr({
        ...input,
        opening: { date: '2024-01-01', valueAud: '1000' },
        closing: { date: '2025-01-01', valueAud: '1100' },
      })
    ).toMatchObject({ status: 'AVAILABLE', value: '0.099713585934' })
  })

  it('rounds tiny positive and negative returns to unsigned zero', () => {
    for (const [opening, closing] of [
      ['99999999999999999999999999', '99999999999999999999999999.000000000001'],
      ['99999999999999999999999999.000000000001', '99999999999999999999999999'],
    ]) {
      expect(
        calculateFixtureXirr({
          ...input,
          opening: { ...input.opening, valueAud: opening },
          closing: { ...input.closing, valueAud: closing },
        })
      ).toMatchObject({ status: 'AVAILABLE', value: '0.000000000000' })
    }
  })

  it('does not guess when an exact rounding boundary cannot be bracketed', () => {
    expect(
      calculateFixtureXirr({
        ...input,
        opening: { ...input.opening, valueAud: '2' },
        closing: { ...input.closing, valueAud: '2.000000000001' },
      })
    ).toMatchObject({ status: 'UNAVAILABLE', reason: 'NON_CONVERGENCE' })
  })

  it('does not silently solve multi-sign-change or insufficient cash flows', () => {
    expect(
      calculateFixtureXirr({
        ...input,
        opening: { ...input.opening, valueAud: '0' },
      })
    ).toMatchObject({
      status: 'UNAVAILABLE',
      reason: 'INSUFFICIENT_SIGN_CHANGE',
    })
    expect(
      calculateFixtureXirr({
        ...input,
        opening: { ...input.opening, valueAud: '100' },
        closing: { date: '2028-01-01', valueAud: '0' },
        flows: [
          { date: '2026-01-01', externalFlowAud: '-230' },
          { date: '2027-01-01', externalFlowAud: '132' },
        ],
      })
    ).toMatchObject({ status: 'UNAVAILABLE', reason: 'MULTIPLE_SIGN_CHANGES' })
  })

  it('reports incomplete, missing and out-of-range results explicitly', () => {
    expect(
      calculateFixtureXirr({ ...input, sourceCompleteness: 'INCOMPLETE' })
    ).toMatchObject({ status: 'UNAVAILABLE', reason: 'INCOMPLETE_SOURCE' })
    expect(
      calculateFixtureXirr({
        ...input,
        closing: { ...input.closing, valueAud: null },
      })
    ).toMatchObject({ status: 'UNAVAILABLE', reason: 'MISSING_INPUT' })
    expect(
      calculateFixtureXirr({
        ...input,
        flows: [{ date: '2025-06-01', externalFlowAud: null }],
      })
    ).toMatchObject({ status: 'UNAVAILABLE', reason: 'MISSING_INPUT' })
    expect(
      calculateFixtureXirr({
        ...input,
        closing: { date: '2025-01-02', valueAud: '0.000000000001' },
      })
    ).toMatchObject({
      status: 'UNAVAILABLE',
      reason: 'ROOT_OUTSIDE_SUPPORTED_RANGE',
    })
  })

  it('rejects invalid dates, flow ordering, amounts and period bounds', () => {
    expect(() =>
      calculateFixtureXirr({
        ...input,
        opening: { ...input.opening, date: '2025-02-29' },
      })
    ).toThrow('valid UTC dates')
    expect(() =>
      calculateFixtureXirr({
        ...input,
        flows: [{ date: input.opening.date, externalFlowAud: '1' }],
      })
    ).toThrow('ordered within the period')
    expect(() =>
      calculateFixtureXirr({
        ...input,
        flows: [{ date: '2026-01-02', externalFlowAud: '1' }],
      })
    ).toThrow('ordered within the period')
    expect(() =>
      calculateFixtureXirr({
        ...input,
        flows: [
          { date: '2025-08-01', externalFlowAud: '1' },
          { date: '2025-07-01', externalFlowAud: '1' },
        ],
      })
    ).toThrow('ordered within the period')
    expect(() =>
      calculateFixtureXirr({
        ...input,
        opening: { ...input.opening, valueAud: '-1' },
      })
    ).toThrow('invalid accounting amount')
    expect(() =>
      calculateFixtureXirr({
        ...input,
        closing: { ...input.closing, date: input.opening.date },
      })
    ).toThrow('period or completeness')
  })

  it('bounds the number of dated flow inputs', () => {
    const flows = Array.from({ length: 100 }, (_, index) => ({
      date: new Date(Date.parse('2025-01-02') + index * 86_400_000)
        .toISOString()
        .slice(0, 10),
      externalFlowAud: '1',
    }))
    expect(
      calculateFixtureXirr({
        ...input,
        closing: { ...input.closing, valueAud: '1200' },
        flows,
      })
    ).toMatchObject({ status: 'AVAILABLE' })
    expect(() =>
      calculateFixtureXirr({ ...input, flows: [...flows, flows[99]] })
    ).toThrow('period or completeness')
  })
})
