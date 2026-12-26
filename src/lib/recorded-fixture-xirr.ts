import {
  AccountingDecimal,
  isAccountingAmount,
  isAccountingCurrency,
  isAccountingDate,
} from './accounting-values.js'
import { calculateFixtureXirr, MAX_FIXTURE_XIRR_FLOWS } from './fixture-xirr.js'
import {
  assessHistoricalValuationFx,
  type HistoricalFxObservation,
} from './historical-account-valuation.js'
import type { readRecordedFixturePortfolioSnapshot } from './recorded-fixture-portfolio-snapshot.js'

const FlowDecimal = AccountingDecimal.clone({ precision: 120 })

type Snapshot = Awaited<ReturnType<typeof readRecordedFixturePortfolioSnapshot>>
type Flow = Pick<
  Snapshot['period']['flows']['events'][number],
  'effectiveDate' | 'currency' | 'amount'
>
type Boundary =
  | { status: 'AVAILABLE'; date: string; totalValueAud: string }
  | { status: 'UNAVAILABLE'; date: string }

type FixtureSnapshot = {
  valuationStatus: Snapshot['valuationStatus']
  period: {
    fromDate: string
    toDate: string
    flows: { events: Flow[] }
  }
  opening: Boundary
  closing: Boundary
}

function signedAccountingAmount(value: string) {
  return isAccountingAmount(value.startsWith('-') ? value.slice(1) : value)
}

/**
 * Fixture-only calculation. The caller must revalidate snapshot freshness and all sources.
 */
export function calculateRecordedFixtureXirr(
  snapshot: FixtureSnapshot,
  options?: {
    fx: Array<{ date: string; observation: HistoricalFxObservation }>
    now?: Date
  }
) {
  const result = {
    methodology: 'recorded-fixture-xirr-v1' as const,
    inputVerification: 'CALLER_ASSERTED' as const,
    reportingCurrency: 'AUD' as const,
  }
  const unavailable = (
    reason:
      | 'BOUNDARY_VALUATION_UNAVAILABLE'
      | 'NON_AUD_FLOW'
      | 'TOO_MANY_FLOWS'
      | 'AMOUNT_OUT_OF_RANGE'
  ) => ({ ...result, status: 'UNAVAILABLE' as const, reason })
  const { opening, closing, period } = snapshot
  if (
    opening.date !== period.fromDate ||
    closing.date !== period.toDate ||
    (snapshot.valuationStatus === 'AVAILABLE') !==
      (opening.status === 'AVAILABLE' && closing.status === 'AVAILABLE')
  )
    throw new Error('Fixture snapshot boundary identity is inconsistent')
  if (opening.status !== 'AVAILABLE' || closing.status !== 'AVAILABLE')
    return unavailable('BOUNDARY_VALUATION_UNAVAILABLE')
  const events = period.flows.events
  if (!options && events.some((event) => event.currency !== 'AUD'))
    return unavailable('NON_AUD_FLOW')
  if (events.length > MAX_FIXTURE_XIRR_FLOWS)
    return unavailable('TOO_MANY_FLOWS')
  if (
    !isAccountingAmount(opening.totalValueAud) ||
    !isAccountingAmount(closing.totalValueAud) ||
    events.some((event) => !signedAccountingAmount(event.amount))
  )
    return unavailable('AMOUNT_OUT_OF_RANGE')
  const fx = new Map<string, HistoricalFxObservation>()
  if (options) {
    if (
      !Array.isArray(options.fx) ||
      options.fx.length > MAX_FIXTURE_XIRR_FLOWS
    )
      throw new Error('Fixture flow FX observations exceed the supported limit')
    for (const { date, observation } of options.fx) {
      if (
        !isAccountingDate(date) ||
        !isAccountingCurrency(observation.currency) ||
        observation.currency === 'AUD'
      )
        throw new Error('Fixture flow FX observation identity is invalid')
      const key = JSON.stringify([date, observation.currency])
      if (fx.has(key))
        throw new Error('Fixture flow FX observations contain duplicate keys')
      fx.set(key, observation)
    }
  }
  const now = options?.now ?? new Date()
  const converted = events.map((event) => {
    const assessment = assessHistoricalValuationFx(
      event.currency,
      event.effectiveDate,
      fx.get(JSON.stringify([event.effectiveDate, event.currency])),
      now
    )
    return {
      effectiveDate: event.effectiveDate,
      currency: event.currency,
      amount: event.amount,
      ...assessment,
      amountAud:
        assessment.rateToAud === null
          ? null
          : new FlowDecimal(event.amount).mul(assessment.rateToAud).toFixed(12),
    }
  })
  const issues = converted.flatMap((flow, index) =>
    flow.problem
      ? [
          {
            index,
            code: flow.problem,
            date: flow.effectiveDate,
            currency: flow.currency,
            observation: flow.observation,
            ageBusinessDays: flow.ageBusinessDays,
          },
        ]
      : []
  )
  if (issues.length)
    return {
      ...result,
      status: 'UNAVAILABLE' as const,
      reason: 'FX_UNAVAILABLE' as const,
      issues,
    }
  if (
    converted.some(
      (flow) =>
        flow.amountAud === null || !signedAccountingAmount(flow.amountAud)
    )
  )
    return unavailable('AMOUNT_OUT_OF_RANGE')
  const xirr = calculateFixtureXirr({
    opening: { date: period.fromDate, valueAud: opening.totalValueAud },
    closing: { date: period.toDate, valueAud: closing.totalValueAud },
    flows: converted.map((flow) => ({
      date: flow.effectiveDate,
      externalFlowAud: flow.amountAud,
    })),
    sourceCompleteness: 'COMPLETE',
  })
  return {
    ...result,
    ...xirr,
    methodology: result.methodology,
    convertedFlows: converted,
  }
}
