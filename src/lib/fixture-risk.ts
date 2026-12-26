import {
  AccountingDecimal,
  isAccountingAmount,
  isAccountingDate,
} from './accounting-values.js'

const RiskDecimal = AccountingDecimal.clone({ precision: 80 })
const DAY_MS = 86_400_000
const MIN_DAYS = 30
const MAX_DAYS = 3660

type Amount = InstanceType<typeof RiskDecimal>
type UnavailableReason =
  | 'INCOMPLETE_SOURCE'
  | 'INCOMPLETE_SAMPLE'
  | 'INSUFFICIENT_SAMPLE'
  | 'NON_POSITIVE_WEALTH'
  | 'MISSING_RISK_FREE_RATE'
  | 'ZERO_VARIANCE'
type Metric =
  | { status: 'AVAILABLE'; value: string }
  | { status: 'UNAVAILABLE'; reason: UnavailableReason }

interface FixtureRiskInput {
  startDate: string
  endDate: string
  calendar: 'CALENDAR_DAYS'
  samples: Array<{ date: string; returnFraction: string | null }>
  sourceCompleteness: 'COMPLETE' | 'INCOMPLETE'
  annualRiskFreeFraction: string | null
}

function day(value: string) {
  if (!isAccountingDate(value)) throw new Error('Risk requires valid UTC dates')
  return Date.parse(value) / DAY_MS
}

function fraction(value: string | null): Amount | null {
  if (value === null) return null
  const magnitude =
    typeof value === 'string' && value.startsWith('-') ? value.slice(1) : value
  if (!isAccountingAmount(magnitude))
    throw new Error('Risk contains an invalid fraction')
  return new RiskDecimal(value)
}

function available(value: Amount): Metric {
  const rounded = value.toDecimalPlaces(12, RiskDecimal.ROUND_HALF_UP)
  return {
    status: 'AVAILABLE',
    value: rounded.isZero() ? '0.000000000000' : rounded.toFixed(12),
  }
}

function unavailable(reason: UnavailableReason): Metric {
  return { status: 'UNAVAILABLE', reason }
}

/** Fixture-only risk metrics for caller-asserted daily flow-adjusted returns. */
export function calculateFixtureRisk(input: FixtureRiskInput) {
  const start = day(input.startDate)
  const end = day(input.endDate)
  if (
    end <= start ||
    end - start > MAX_DAYS ||
    input.calendar !== 'CALENDAR_DAYS' ||
    !Array.isArray(input.samples) ||
    input.samples.length > MAX_DAYS ||
    !['COMPLETE', 'INCOMPLETE'].includes(input.sourceCompleteness)
  )
    throw new Error('Risk period, calendar or completeness is invalid')

  const riskFree = fraction(input.annualRiskFreeFraction)
  if (riskFree !== null && riskFree.lte(-1))
    throw new Error('Risk-free rate must be greater than -100%')
  let lastDay = start
  let gap = false
  const samples = input.samples.map((sample) => {
    const sampleDay = day(sample.date)
    if (sampleDay <= lastDay || sampleDay > end)
      throw new Error(
        'Risk sample dates must be strictly ordered in the period'
      )
    if (sampleDay !== lastDay + 1) gap = true
    lastDay = sampleDay
    const value = fraction(sample.returnFraction)
    if (value !== null && value.lt(-1))
      throw new Error('Daily risk return cannot be less than -100%')
    return value
  })

  const result = {
    methodology: 'fixture-daily-risk-calendar365-v1' as const,
    inputVerification: 'CALLER_ASSERTED' as const,
    calendar: 'CALENDAR_DAYS' as const,
    period: { from: input.startDate, to: input.endDate },
    sampleCount: samples.length,
  }
  const allUnavailable = (reason: UnavailableReason) => ({
    ...result,
    maxDrawdown: unavailable(reason),
    annualizedVolatility: unavailable(reason),
    sharpeRatio: unavailable(reason),
  })
  if (input.sourceCompleteness === 'INCOMPLETE')
    return allUnavailable('INCOMPLETE_SOURCE')
  if (gap || lastDay !== end || samples.some((sample) => sample === null))
    return allUnavailable('INCOMPLETE_SAMPLE')
  if (samples.length < MIN_DAYS) return allUnavailable('INSUFFICIENT_SAMPLE')

  let wealth = new RiskDecimal(1)
  let peak = new RiskDecimal(1)
  let maxDrawdown = new RiskDecimal(0)
  const returns: Amount[] = []
  for (const sample of samples) {
    if (sample === null) throw new Error('Risk sample is missing')
    if (wealth.isZero()) return allUnavailable('NON_POSITIVE_WEALTH')
    wealth = wealth.mul(sample.plus(1))
    if (wealth.gt(peak)) peak = wealth
    maxDrawdown = RiskDecimal.max(
      maxDrawdown,
      new RiskDecimal(1).minus(wealth.div(peak))
    )
    returns.push(sample)
  }
  const drawdown = available(maxDrawdown)
  if (wealth.isZero())
    return {
      ...result,
      maxDrawdown: drawdown,
      annualizedVolatility: unavailable('NON_POSITIVE_WEALTH'),
      sharpeRatio: unavailable('NON_POSITIVE_WEALTH'),
    }

  const count = new RiskDecimal(returns.length)
  const mean = returns
    .reduce((sum, value) => sum.plus(value), new RiskDecimal(0))
    .div(count)
  const variance = returns
    .reduce(
      (sum, value) => sum.plus(value.minus(mean).pow(2)),
      new RiskDecimal(0)
    )
    .div(count.minus(1))
  const dailyDeviation = variance.sqrt()
  const annualFactor = new RiskDecimal(365).sqrt()
  const annualizedVolatility = available(dailyDeviation.mul(annualFactor))
  let sharpeRatio: Metric
  if (riskFree === null) {
    sharpeRatio = unavailable('MISSING_RISK_FREE_RATE')
  } else if (dailyDeviation.isZero()) {
    sharpeRatio = unavailable('ZERO_VARIANCE')
  } else {
    const dailyRiskFree = riskFree
      .plus(1)
      .pow(new RiskDecimal(1).div(365))
      .minus(1)
    sharpeRatio = available(
      mean.minus(dailyRiskFree).div(dailyDeviation).mul(annualFactor)
    )
  }
  return { ...result, maxDrawdown: drawdown, annualizedVolatility, sharpeRatio }
}
