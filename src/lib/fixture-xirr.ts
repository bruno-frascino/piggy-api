import {
  AccountingDecimal,
  isAccountingAmount,
  isAccountingDate,
} from './accounting-values.js'

const XirrDecimal = AccountingDecimal.clone({ precision: 80 })
const DAY_MS = 86_400_000
export const MAX_FIXTURE_XIRR_FLOWS = 100
const LOG_RATE_BOUND = 25
const MAX_ITERATIONS = 160

type Amount = InstanceType<typeof XirrDecimal>
type UnavailableReason =
  | 'INCOMPLETE_SOURCE'
  | 'MISSING_INPUT'
  | 'INSUFFICIENT_SIGN_CHANGE'
  | 'MULTIPLE_SIGN_CHANGES'
  | 'ROOT_OUTSIDE_SUPPORTED_RANGE'
  | 'NON_CONVERGENCE'

interface FixtureXirrInput {
  opening: { date: string; valueAud: string | null }
  closing: { date: string; valueAud: string | null }
  flows: Array<{ date: string; externalFlowAud: string | null }>
  sourceCompleteness: 'COMPLETE' | 'INCOMPLETE'
}

function day(value: string) {
  if (!isAccountingDate(value)) throw new Error('XIRR requires valid UTC dates')
  return Date.parse(value) / DAY_MS
}

function amount(value: string | null, signed: boolean): Amount | null {
  if (value === null) return null
  const magnitude = signed && value.startsWith('-') ? value.slice(1) : value
  if (!isAccountingAmount(magnitude))
    throw new Error('XIRR contains an invalid accounting amount')
  return new XirrDecimal(value)
}

function npvAtLogRate(
  flows: Array<{ day: number; cash: Amount }>,
  logRate: Amount
) {
  const negativeRate = logRate.lt(0)
  const anchor = negativeRate ? flows[flows.length - 1].day : flows[0].day
  const dailyDiscount = logRate.abs().negated().div(365).exp()
  return flows.reduce((sum, flow) => {
    const distance = negativeRate ? anchor - flow.day : flow.day - anchor
    return sum.plus(flow.cash.mul(dailyDiscount.pow(distance)))
  }, new XirrDecimal(0))
}

function formattedRate(logRate: Amount) {
  const rounded = logRate
    .exp()
    .minus(1)
    .toDecimalPlaces(12, XirrDecimal.ROUND_HALF_UP)
  return rounded.isZero() ? '0.000000000000' : rounded.toFixed(12)
}

/** Fixture-only XIRR; closing value must include all closing-date flows. */
export function calculateFixtureXirr(input: FixtureXirrInput) {
  const openingDay = day(input.opening.date)
  const closingDay = day(input.closing.date)
  if (
    closingDay <= openingDay ||
    !Array.isArray(input.flows) ||
    input.flows.length > MAX_FIXTURE_XIRR_FLOWS ||
    !['COMPLETE', 'INCOMPLETE'].includes(input.sourceCompleteness)
  )
    throw new Error('XIRR period or completeness is invalid')

  const opening = amount(input.opening.valueAud, false)
  const closing = amount(input.closing.valueAud, false)
  let lastDay = openingDay
  const externalFlows = input.flows.map((flow) => {
    const flowDay = day(flow.date)
    if (flowDay < lastDay || flowDay <= openingDay || flowDay > closingDay)
      throw new Error('XIRR flow dates must be ordered within the period')
    lastDay = flowDay
    return { day: flowDay, cash: amount(flow.externalFlowAud, true) }
  })

  const result = {
    methodology: 'fixture-xirr-act365-bisection-v1' as const,
    inputVerification: 'CALLER_ASSERTED' as const,
    reportingCurrency: 'AUD' as const,
    period: { from: input.opening.date, to: input.closing.date },
  }
  const unavailable = (reason: UnavailableReason) => ({
    ...result,
    status: 'UNAVAILABLE' as const,
    reason,
  })
  if (input.sourceCompleteness === 'INCOMPLETE')
    return unavailable('INCOMPLETE_SOURCE')
  if (
    opening === null ||
    closing === null ||
    externalFlows.some((flow) => flow.cash === null)
  )
    return unavailable('MISSING_INPUT')

  const grouped = new Map<number, Amount>()
  const add = (date: number, cash: Amount) =>
    grouped.set(date, (grouped.get(date) ?? new XirrDecimal(0)).plus(cash))
  add(openingDay, opening.negated())
  for (const flow of externalFlows) {
    if (flow.cash === null) throw new Error('XIRR flow is missing')
    add(flow.day, flow.cash.negated())
  }
  add(closingDay, closing)
  const flows = Array.from(grouped, ([date, cash]) => ({
    day: date,
    cash,
  })).filter((flow) => !flow.cash.isZero())

  let signChanges = 0
  for (let index = 1; index < flows.length; index++)
    if (flows[index].cash.isPositive() !== flows[index - 1].cash.isPositive())
      signChanges++
  if (signChanges === 0) return unavailable('INSUFFICIENT_SIGN_CHANGE')
  if (signChanges > 1) return unavailable('MULTIPLE_SIGN_CHANGES')

  let lower = new XirrDecimal(-LOG_RATE_BOUND)
  let upper = new XirrDecimal(LOG_RATE_BOUND)
  let lowerNpv = npvAtLogRate(flows, lower)
  const upperNpv = npvAtLogRate(flows, upper)
  const available = (value: string) => ({
    ...result,
    status: 'AVAILABLE' as const,
    value,
  })
  if (lowerNpv.isZero() || upperNpv.isZero())
    return unavailable('NON_CONVERGENCE')
  if (lowerNpv.isPositive() === upperNpv.isPositive())
    return unavailable('ROOT_OUTSIDE_SUPPORTED_RANGE')

  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
    const midpoint = lower.plus(upper).div(2)
    const midpointNpv = npvAtLogRate(flows, midpoint)
    if (midpointNpv.isZero())
      return midpoint.isZero()
        ? available('0.000000000000')
        : unavailable('NON_CONVERGENCE')
    if (midpointNpv.isPositive() === lowerNpv.isPositive()) {
      lower = midpoint
      lowerNpv = midpointNpv
    } else {
      upper = midpoint
    }
    const lowerRate = formattedRate(lower)
    if (lowerRate === formattedRate(upper)) return available(lowerRate)
  }
  return unavailable('NON_CONVERGENCE')
}
