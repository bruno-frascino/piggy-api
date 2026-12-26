import { AccountingDecimal, isAccountingAmount } from './accounting-values.js'

const PerformanceDecimal = AccountingDecimal.clone({ precision: 120 })
const MAX_BOUNDARIES = 1000
const RETURN_SCALE = 1_000_000_000_000n

interface FixtureValuation {
  at: string
  valueAud: string | null
}

interface FixtureFlowBoundary {
  at: string
  beforeAud: string | null
  externalFlowAud: string
  afterAud: string | null
}

interface FixturePerformanceInput {
  opening: FixtureValuation
  closing: FixtureValuation
  flows: FixtureFlowBoundary[]
  sourceCompleteness: 'COMPLETE' | 'INCOMPLETE'
}

type UnavailableReason =
  | 'INCOMPLETE_SOURCE'
  | 'MISSING_VALUATION'
  | 'NON_POSITIVE_INTERVAL_START'

type Metric =
  | { status: 'AVAILABLE'; value: string }
  | { status: 'UNAVAILABLE'; reason: UnavailableReason }

function instant(value: string) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)
  )
    throw new Error('Performance requires canonical UTC timestamps')
  const parsed = new Date(value)
  const canonical = value.length === 20 ? value.replace('Z', '.000Z') : value
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString() !== canonical)
    throw new Error('Performance requires canonical UTC timestamps')
  return parsed.getTime()
}

function signedAmount(value: string) {
  if (
    typeof value !== 'string' ||
    !isAccountingAmount(value.startsWith('-') ? value.slice(1) : value)
  )
    throw new Error('Performance contains an invalid external flow')
  return new PerformanceDecimal(value)
}

function valuation(value: string | null) {
  if (value === null) return null
  if (!isAccountingAmount(value))
    throw new Error('Performance contains an invalid valuation')
  return new PerformanceDecimal(value)
}

function gcd(left: bigint, right: bigint): bigint {
  while (right !== 0n) {
    const remainder = left % right
    left = right
    right = remainder
  }
  return left
}

function scaled(value: InstanceType<typeof PerformanceDecimal>) {
  return BigInt(value.toFixed(12).replace('.', ''))
}

function linkFactor(
  numerator: bigint,
  denominator: bigint,
  end: InstanceType<typeof PerformanceDecimal>,
  start: InstanceType<typeof PerformanceDecimal>
) {
  let nextNumerator = scaled(end)
  let nextDenominator = scaled(start)
  if (numerator === 0n || nextNumerator === 0n)
    return { numerator: 0n, denominator: 1n }
  let common = gcd(nextNumerator, nextDenominator)
  nextNumerator /= common
  nextDenominator /= common
  common = gcd(nextNumerator, denominator)
  nextNumerator /= common
  denominator /= common
  common = gcd(numerator, nextDenominator)
  numerator /= common
  nextDenominator /= common
  return {
    numerator: numerator * nextNumerator,
    denominator: denominator * nextDenominator,
  }
}

function formatReturn(numerator: bigint, denominator: bigint) {
  const difference = numerator - denominator
  const absolute = difference < 0n ? -difference : difference
  const scaledDifference = absolute * RETURN_SCALE
  let rounded = scaledDifference / denominator
  if ((scaledDifference % denominator) * 2n >= denominator) rounded++
  const sign = difference < 0n && rounded !== 0n ? '-' : ''
  return `${sign}${rounded / RETURN_SCALE}.${(rounded % RETURN_SCALE)
    .toString()
    .padStart(12, '0')}`
}

/** Fixture-only calculation; callers must verify completeness and source provenance. */
export function calculateFixturePerformance(input: FixturePerformanceInput) {
  const openingAt = instant(input.opening.at)
  const closingAt = instant(input.closing.at)
  if (
    closingAt <= openingAt ||
    !Array.isArray(input.flows) ||
    input.flows.length > MAX_BOUNDARIES ||
    !['COMPLETE', 'INCOMPLETE'].includes(input.sourceCompleteness)
  )
    throw new Error('Performance period or completeness is invalid')

  const opening = valuation(input.opening.valueAud)
  const closing = valuation(input.closing.valueAud)
  let lastAt = openingAt
  const flows = input.flows.map((flow) => {
    const at = instant(flow.at)
    if (at <= lastAt || at >= closingAt)
      throw new Error('Performance flow boundaries must be strictly ordered')
    lastAt = at
    const before = valuation(flow.beforeAud)
    const after = valuation(flow.afterAud)
    const externalFlow = signedAmount(flow.externalFlowAud)
    if (before && after && !before.plus(externalFlow).eq(after))
      throw new Error('Performance flow boundary does not reconcile')
    return { before, after, externalFlow }
  })

  const result = {
    methodology: 'fixture-exact-flow-boundary-v1' as const,
    inputVerification: 'CALLER_ASSERTED' as const,
    reportingCurrency: 'AUD' as const,
    period: { from: input.opening.at, to: input.closing.at },
  }
  const unavailable = (reason: UnavailableReason) => ({
    ...result,
    investmentGain: { status: 'UNAVAILABLE' as const, reason },
    timeWeightedReturn: { status: 'UNAVAILABLE' as const, reason },
  })
  if (input.sourceCompleteness !== 'COMPLETE')
    return unavailable('INCOMPLETE_SOURCE')
  if (
    opening === null ||
    closing === null ||
    flows.some(({ before, after }) => before === null || after === null)
  )
    return unavailable('MISSING_VALUATION')

  const contributions = flows.reduce(
    (sum, flow) => sum.plus(flow.externalFlow),
    new PerformanceDecimal(0)
  )
  const investmentGain: Metric = {
    status: 'AVAILABLE',
    value: closing.minus(opening).minus(contributions).toFixed(),
  }
  let intervalStart = opening
  let factor = { numerator: 1n, denominator: 1n }
  for (const flow of flows) {
    if (intervalStart.lte(0))
      return {
        ...result,
        investmentGain,
        timeWeightedReturn: {
          status: 'UNAVAILABLE' as const,
          reason: 'NON_POSITIVE_INTERVAL_START' as const,
        },
      }
    if (flow.before === null || flow.after === null)
      throw new Error('Performance flow boundary is missing')
    factor = linkFactor(
      factor.numerator,
      factor.denominator,
      flow.before,
      intervalStart
    )
    intervalStart = flow.after
  }
  if (intervalStart.lte(0))
    return {
      ...result,
      investmentGain,
      timeWeightedReturn: {
        status: 'UNAVAILABLE' as const,
        reason: 'NON_POSITIVE_INTERVAL_START' as const,
      },
    }
  const linked = linkFactor(
    factor.numerator,
    factor.denominator,
    closing,
    intervalStart
  )
  const timeWeightedReturn: Metric = {
    status: 'AVAILABLE',
    value: formatReturn(linked.numerator, linked.denominator),
  }
  return { ...result, investmentGain, timeWeightedReturn }
}
