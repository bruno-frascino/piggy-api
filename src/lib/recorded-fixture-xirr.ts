import { isAccountingAmount } from './accounting-values.js'
import { calculateFixtureXirr, MAX_FIXTURE_XIRR_FLOWS } from './fixture-xirr.js'
import type { readRecordedFixturePortfolioSnapshot } from './recorded-fixture-portfolio-snapshot.js'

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
export function calculateRecordedFixtureXirr(snapshot: FixtureSnapshot) {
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
  if (events.some((event) => event.currency !== 'AUD'))
    return unavailable('NON_AUD_FLOW')
  if (events.length > MAX_FIXTURE_XIRR_FLOWS)
    return unavailable('TOO_MANY_FLOWS')
  if (
    !isAccountingAmount(opening.totalValueAud) ||
    !isAccountingAmount(closing.totalValueAud) ||
    events.some((event) => !signedAccountingAmount(event.amount))
  )
    return unavailable('AMOUNT_OUT_OF_RANGE')
  const xirr = calculateFixtureXirr({
    opening: { date: period.fromDate, valueAud: opening.totalValueAud },
    closing: { date: period.toDate, valueAud: closing.totalValueAud },
    flows: events.map((event) => ({
      date: event.effectiveDate,
      externalFlowAud: event.amount,
    })),
    sourceCompleteness: 'COMPLETE',
  })
  return { ...result, ...xirr, methodology: result.methodology }
}
