import { describe, expect, it } from 'vitest'
import { calculateFixturePerformance } from './fixture-performance.js'

const opening = { at: '2026-01-01T00:00:00Z', valueAud: '1000' }
const closing = { at: '2026-12-31T00:00:00Z', valueAud: '1760' }
const contribution = {
  at: '2026-06-01T00:00:00Z',
  beforeAud: '1100',
  externalFlowAud: '500',
  afterAud: '1600',
}
const input = {
  opening,
  closing,
  flows: [contribution],
  sourceCompleteness: 'COMPLETE' as const,
}

describe('fixture performance calculation', () => {
  it('links exact flow boundaries without treating a deposit as investment gain', () => {
    expect(calculateFixturePerformance(input)).toMatchObject({
      inputVerification: 'CALLER_ASSERTED',
      reportingCurrency: 'AUD',
      investmentGain: { status: 'AVAILABLE', value: '260' },
      timeWeightedReturn: { status: 'AVAILABLE', value: '0.210000000000' },
    })
  })

  it('excludes withdrawals from gain and geometric performance', () => {
    expect(
      calculateFixturePerformance({
        ...input,
        closing: { ...closing, valueAud: '660' },
        flows: [
          {
            ...contribution,
            externalFlowAud: '-500',
            afterAud: '600',
          },
        ],
      })
    ).toMatchObject({
      investmentGain: { status: 'AVAILABLE', value: '160' },
      timeWeightedReturn: { status: 'AVAILABLE', value: '0.210000000000' },
    })
  })

  it('links multiple flows and calculates periods without flows', () => {
    expect(
      calculateFixturePerformance({
        ...input,
        closing: { ...closing, valueAud: '1386' },
        flows: [
          contribution,
          {
            at: '2026-09-01T00:00:00Z',
            beforeAud: '1760',
            externalFlowAud: '-500',
            afterAud: '1260',
          },
        ],
      })
    ).toMatchObject({
      investmentGain: { status: 'AVAILABLE', value: '386' },
      timeWeightedReturn: { status: 'AVAILABLE', value: '0.331000000000' },
    })
    expect(calculateFixturePerformance({ ...input, flows: [] })).toMatchObject({
      investmentGain: { status: 'AVAILABLE', value: '760' },
      timeWeightedReturn: { status: 'AVAILABLE', value: '0.760000000000' },
    })
  })

  it('handles a zero ending value as a complete loss', () => {
    expect(
      calculateFixturePerformance({
        ...input,
        closing: { ...closing, valueAud: '0' },
        flows: [],
      })
    ).toMatchObject({
      investmentGain: { status: 'AVAILABLE', value: '-1000' },
      timeWeightedReturn: { status: 'AVAILABLE', value: '-1.000000000000' },
    })
  })

  it('returns a gain but no TWR when an interval starts with zero', () => {
    expect(
      calculateFixturePerformance({
        ...input,
        opening: { ...opening, valueAud: '0' },
        closing: { ...closing, valueAud: '100' },
        flows: [],
      })
    ).toMatchObject({
      investmentGain: { status: 'AVAILABLE', value: '100' },
      timeWeightedReturn: {
        status: 'UNAVAILABLE',
        reason: 'NON_POSITIVE_INTERVAL_START',
      },
    })
    expect(
      calculateFixturePerformance({
        ...input,
        closing: { ...closing, valueAud: '0' },
        flows: [{ ...contribution, externalFlowAud: '-1100', afterAud: '0' }],
      })
    ).toMatchObject({
      timeWeightedReturn: {
        status: 'UNAVAILABLE',
        reason: 'NON_POSITIVE_INTERVAL_START',
      },
    })
  })

  it('keeps both metrics unavailable when sources or boundary values are incomplete', () => {
    expect(
      calculateFixturePerformance({
        ...input,
        sourceCompleteness: 'INCOMPLETE',
      })
    ).toMatchObject({
      investmentGain: { status: 'UNAVAILABLE', reason: 'INCOMPLETE_SOURCE' },
      timeWeightedReturn: {
        status: 'UNAVAILABLE',
        reason: 'INCOMPLETE_SOURCE',
      },
    })
    for (const candidate of [
      { ...input, opening: { ...opening, valueAud: null } },
      { ...input, closing: { ...closing, valueAud: null } },
      { ...input, flows: [{ ...contribution, beforeAud: null }] },
      { ...input, flows: [{ ...contribution, afterAud: null }] },
    ]) {
      expect(calculateFixturePerformance(candidate)).toMatchObject({
        investmentGain: { status: 'UNAVAILABLE', reason: 'MISSING_VALUATION' },
        timeWeightedReturn: {
          status: 'UNAVAILABLE',
          reason: 'MISSING_VALUATION',
        },
      })
    }
  })

  it('rejects unreconciled or unordered flow boundaries', () => {
    expect(() =>
      calculateFixturePerformance({
        ...input,
        flows: [{ ...contribution, afterAud: '1599' }],
      })
    ).toThrow('does not reconcile')
    for (const at of [opening.at, closing.at, '2026-01-01T11:00:00+11:00']) {
      expect(() =>
        calculateFixturePerformance({
          ...input,
          flows: [{ ...contribution, at }],
        })
      ).toThrow()
    }
    expect(() =>
      calculateFixturePerformance({
        ...input,
        flows: [contribution, contribution],
      })
    ).toThrow('strictly ordered')
  })

  it('rejects invalid monetary inputs and incomplete periods', () => {
    for (const amount of ['-1', 'NaN', '1e3', '0.0000000000001']) {
      expect(() =>
        calculateFixturePerformance({
          ...input,
          opening: { ...opening, valueAud: amount },
        })
      ).toThrow('invalid valuation')
    }
    expect(() =>
      calculateFixturePerformance({
        ...input,
        flows: [{ ...contribution, externalFlowAud: '--2' }],
      })
    ).toThrow('invalid external flow')
    expect(() =>
      calculateFixturePerformance({
        ...input,
        closing: { ...closing, at: opening.at },
      })
    ).toThrow('period or completeness')
  })

  it('preserves decimal precision for small contributions', () => {
    expect(
      calculateFixturePerformance({
        ...input,
        opening: { ...opening, valueAud: '1.000000000001' },
        closing: { ...closing, valueAud: '1.000000000003' },
        flows: [
          {
            ...contribution,
            beforeAud: '1.000000000001',
            externalFlowAud: '0.000000000001',
            afterAud: '1.000000000002',
          },
        ],
      })
    ).toMatchObject({
      investmentGain: { status: 'AVAILABLE', value: '0.000000000001' },
      timeWeightedReturn: { status: 'AVAILABLE', value: '0.000000000001' },
    })
  })

  it('rounds positive and negative half-way returns away from zero', () => {
    for (const [valueAud, expected] of [
      ['2.000000000001', '0.000000000001'],
      ['1.999999999999', '-0.000000000001'],
    ]) {
      expect(
        calculateFixturePerformance({
          ...input,
          opening: { ...opening, valueAud: '2' },
          closing: { ...closing, valueAud },
          flows: [],
        }).timeWeightedReturn
      ).toEqual({ status: 'AVAILABLE', value: expected })
    }
  })

  it('accepts at most 1,000 flow boundaries', () => {
    const flows = Array.from({ length: 1000 }, (_, index) => ({
      ...contribution,
      at: new Date(Date.parse(contribution.at) + index * 1000)
        .toISOString()
        .replace('.000Z', 'Z'),
      beforeAud: '1000',
      externalFlowAud: '0',
      afterAud: '1000',
    }))
    expect(calculateFixturePerformance({ ...input, flows })).toMatchObject({
      timeWeightedReturn: { status: 'AVAILABLE', value: '0.760000000000' },
    })
    expect(() =>
      calculateFixturePerformance({ ...input, flows: [...flows, flows[0]] })
    ).toThrow('Performance period or completeness is invalid')
  })
})
