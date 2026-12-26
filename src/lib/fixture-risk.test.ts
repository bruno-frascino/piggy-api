import { describe, expect, it } from 'vitest'
import { calculateFixtureRisk } from './fixture-risk.js'

function samples(returns: Array<string | null>) {
  return returns.map((returnFraction, index) => ({
    date: new Date(Date.parse('2025-01-02') + index * 86_400_000)
      .toISOString()
      .slice(0, 10),
    returnFraction,
  }))
}

const input = {
  startDate: '2025-01-01',
  endDate: '2025-01-31',
  calendar: 'CALENDAR_DAYS' as const,
  samples: samples(Array.from({ length: 30 }, () => '0')),
  sourceCompleteness: 'COMPLETE' as const,
  annualRiskFreeFraction: '0',
}

describe('fixture-only calendar-day risk', () => {
  it('reports zero drawdown and volatility but no Sharpe for constant returns', () => {
    expect(calculateFixtureRisk(input)).toMatchObject({
      methodology: 'fixture-daily-risk-calendar365-v1',
      inputVerification: 'CALLER_ASSERTED',
      calendar: 'CALENDAR_DAYS',
      sampleCount: 30,
      maxDrawdown: { status: 'AVAILABLE', value: '0.000000000000' },
      annualizedVolatility: { status: 'AVAILABLE', value: '0.000000000000' },
      sharpeRatio: { status: 'UNAVAILABLE', reason: 'ZERO_VARIANCE' },
    })
  })

  it('computes flow-adjusted wealth drawdown against its running peak', () => {
    const values = ['0.1', '-0.5', ...Array.from({ length: 28 }, () => '0')]
    expect(
      calculateFixtureRisk({ ...input, samples: samples(values) })
    ).toMatchObject({
      maxDrawdown: { status: 'AVAILABLE', value: '0.500000000000' },
    })
  })

  it('uses sample deviation and 365-day annualisation', () => {
    const values = Array.from({ length: 30 }, (_, index) =>
      index % 2 === 0 ? '0.01' : '-0.01'
    )
    expect(
      calculateFixtureRisk({ ...input, samples: samples(values) })
    ).toMatchObject({
      annualizedVolatility: { status: 'AVAILABLE', value: '0.194315775710' },
      sharpeRatio: { status: 'AVAILABLE', value: '0.000000000000' },
    })
  })

  it('requires an explicit annual risk-free rate for Sharpe, not drawdown or volatility', () => {
    const values = Array.from({ length: 30 }, (_, index) =>
      index % 2 === 0 ? '0.01' : '-0.01'
    )
    expect(
      calculateFixtureRisk({
        ...input,
        samples: samples(values),
        annualRiskFreeFraction: null,
      })
    ).toMatchObject({
      maxDrawdown: { status: 'AVAILABLE' },
      annualizedVolatility: { status: 'AVAILABLE' },
      sharpeRatio: { status: 'UNAVAILABLE', reason: 'MISSING_RISK_FREE_RATE' },
    })
  })

  it('converts an annual risk-free rate to the daily sampling period', () => {
    const values = Array.from({ length: 30 }, (_, index) =>
      index % 2 === 0 ? '0.01' : '-0.01'
    )
    expect(
      calculateFixtureRisk({
        ...input,
        samples: samples(values),
        annualRiskFreeFraction: '0.05',
      })
    ).toMatchObject({
      sharpeRatio: { status: 'AVAILABLE', value: '-0.251103777180' },
    })
  })

  it('marks incomplete sources, sample gaps and missing returns unavailable', () => {
    expect(
      calculateFixtureRisk({ ...input, sourceCompleteness: 'INCOMPLETE' })
    ).toMatchObject({
      maxDrawdown: { status: 'UNAVAILABLE', reason: 'INCOMPLETE_SOURCE' },
    })
    expect(
      calculateFixtureRisk({ ...input, samples: input.samples.slice(1) })
    ).toMatchObject({
      annualizedVolatility: {
        status: 'UNAVAILABLE',
        reason: 'INCOMPLETE_SAMPLE',
      },
    })
    expect(
      calculateFixtureRisk({
        ...input,
        samples: samples([null, ...Array(29).fill('0')]),
      })
    ).toMatchObject({
      sharpeRatio: { status: 'UNAVAILABLE', reason: 'INCOMPLETE_SAMPLE' },
    })
  })

  it('requires at least 30 complete daily observations', () => {
    expect(
      calculateFixtureRisk({
        ...input,
        endDate: '2025-01-30',
        samples: input.samples.slice(0, 29),
      })
    ).toMatchObject({
      maxDrawdown: { status: 'UNAVAILABLE', reason: 'INSUFFICIENT_SAMPLE' },
    })
  })

  it('retains a terminal 100% drawdown but does not annualise zero wealth', () => {
    const values = [...Array.from({ length: 29 }, () => '0'), '-1']
    expect(
      calculateFixtureRisk({ ...input, samples: samples(values) })
    ).toMatchObject({
      maxDrawdown: { status: 'AVAILABLE', value: '1.000000000000' },
      annualizedVolatility: {
        status: 'UNAVAILABLE',
        reason: 'NON_POSITIVE_WEALTH',
      },
      sharpeRatio: { status: 'UNAVAILABLE', reason: 'NON_POSITIVE_WEALTH' },
    })
    expect(
      calculateFixtureRisk({
        ...input,
        samples: samples(['-1', ...Array.from({ length: 29 }, () => '0')]),
      })
    ).toMatchObject({
      maxDrawdown: { status: 'UNAVAILABLE', reason: 'NON_POSITIVE_WEALTH' },
    })
  })

  it('rejects invalid dates, chronology, fractions and risk-free rates', () => {
    expect(() =>
      calculateFixtureRisk({ ...input, startDate: '2025-02-29' })
    ).toThrow('valid UTC dates')
    expect(() =>
      calculateFixtureRisk({ ...input, samples: [...input.samples].reverse() })
    ).toThrow('strictly ordered')
    expect(() =>
      calculateFixtureRisk({ ...input, samples: samples(['-1.000000000001']) })
    ).toThrow('less than -100%')
    expect(() =>
      calculateFixtureRisk({ ...input, annualRiskFreeFraction: '-1' })
    ).toThrow('greater than -100%')
    expect(() =>
      calculateFixtureRisk({ ...input, samples: samples(['NaN']) })
    ).toThrow('invalid fraction')
    expect(() =>
      calculateFixtureRisk({ ...input, endDate: '2036-01-01' })
    ).toThrow('period, calendar or completeness')
  })
})
