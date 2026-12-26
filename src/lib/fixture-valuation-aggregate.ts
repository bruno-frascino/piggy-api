import { AccountingDecimal, isAccountingDate } from './accounting-values.js'
import type { calculateHistoricalAccountValuation } from './historical-account-valuation.js'

const AggregateDecimal = AccountingDecimal.clone({ precision: 120 })
const MAX_ACCOUNTS = 1000
const TOTAL_PATTERN = /^(?:0|[1-9]\d{0,99})(?:\.\d{1,12})?$/

type FixtureValuation = Pick<
  ReturnType<typeof calculateHistoricalAccountValuation>,
  | 'accountId'
  | 'date'
  | 'boundary'
  | 'timezone'
  | 'reportingCurrency'
  | 'methodologyVersion'
  | 'inputVerification'
  | 'completeness'
  | 'totalValueAud'
> & {
  revisionId: string
  revisionStatus: 'CURRENT' | 'STALE' | 'SUPERSEDED'
  accountEligibility: 'ELIGIBLE' | 'INELIGIBLE' | 'UNKNOWN'
}

type IssueReason =
  | 'MISSING_ACCOUNT'
  | 'INELIGIBLE_ACCOUNT'
  | 'UNKNOWN_ELIGIBILITY'
  | 'STALE_REVISION'
  | 'SUPERSEDED_REVISION'
  | 'WRONG_VALUATION_DATE'
  | 'INCOMPLETE_VALUATION'
  | 'MISSING_TOTAL'

function identity(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value
}

/** Aggregates caller-asserted fixture revisions, not verified account snapshots. */
export function aggregateFixtureValuations(input: {
  date: string
  selectedAccountIds: string[]
  valuations: FixtureValuation[]
}) {
  if (
    !isAccountingDate(input.date) ||
    !Array.isArray(input.selectedAccountIds) ||
    input.selectedAccountIds.length === 0 ||
    input.selectedAccountIds.length > MAX_ACCOUNTS ||
    !input.selectedAccountIds.every(identity) ||
    new Set(input.selectedAccountIds).size !==
      input.selectedAccountIds.length ||
    !Array.isArray(input.valuations) ||
    input.valuations.length > input.selectedAccountIds.length
  )
    throw new Error(
      'Fixture aggregation requires a valid date and unique account scope'
    )

  const selected = new Set(input.selectedAccountIds)
  const accounts = new Map<string, FixtureValuation>()
  const revisions = new Set<string>()
  for (const valuation of input.valuations) {
    if (
      !identity(valuation.accountId) ||
      !selected.has(valuation.accountId) ||
      accounts.has(valuation.accountId) ||
      !identity(valuation.revisionId) ||
      revisions.has(valuation.revisionId) ||
      !isAccountingDate(valuation.date) ||
      valuation.boundary !== 'END_OF_DAY' ||
      valuation.timezone !== 'Australia/Sydney' ||
      valuation.reportingCurrency !== 'AUD' ||
      valuation.methodologyVersion !== 'aud-historical-calculation-v1' ||
      valuation.inputVerification !== 'CALLER_ASSERTED' ||
      !['CURRENT', 'STALE', 'SUPERSEDED'].includes(valuation.revisionStatus) ||
      !['ELIGIBLE', 'INELIGIBLE', 'UNKNOWN'].includes(
        valuation.accountEligibility
      ) ||
      !['COMPLETE', 'INCOMPLETE'].includes(valuation.completeness) ||
      (valuation.totalValueAud !== null &&
        (typeof valuation.totalValueAud !== 'string' ||
          !TOTAL_PATTERN.test(valuation.totalValueAud)))
    )
      throw new Error(
        'Fixture valuation identity, metadata or total is invalid'
      )
    accounts.set(valuation.accountId, valuation)
    revisions.add(valuation.revisionId)
  }

  const issues: Array<{ accountId: string; reason: IssueReason }> = []
  const provenance: Array<{ accountId: string; revisionId: string }> = []
  let total = new AggregateDecimal(0)
  for (const accountId of input.selectedAccountIds) {
    const valuation = accounts.get(accountId)
    if (!valuation) {
      issues.push({ accountId, reason: 'MISSING_ACCOUNT' })
      continue
    }
    provenance.push({ accountId, revisionId: valuation.revisionId })
    let reason: IssueReason | null = null
    if (valuation.accountEligibility === 'INELIGIBLE')
      reason = 'INELIGIBLE_ACCOUNT'
    else if (valuation.accountEligibility === 'UNKNOWN')
      reason = 'UNKNOWN_ELIGIBILITY'
    else if (valuation.revisionStatus === 'STALE') reason = 'STALE_REVISION'
    else if (valuation.revisionStatus === 'SUPERSEDED')
      reason = 'SUPERSEDED_REVISION'
    else if (valuation.date !== input.date) reason = 'WRONG_VALUATION_DATE'
    else if (valuation.completeness === 'INCOMPLETE')
      reason = 'INCOMPLETE_VALUATION'
    else if (valuation.totalValueAud === null) reason = 'MISSING_TOTAL'
    if (reason) issues.push({ accountId, reason })
    else if (valuation.totalValueAud !== null)
      total = total.plus(valuation.totalValueAud)
  }
  const result = {
    methodology: 'fixture-selected-account-aggregate-v1' as const,
    inputVerification: 'CALLER_ASSERTED' as const,
    reportingCurrency: 'AUD' as const,
    boundary: 'END_OF_DAY' as const,
    timezone: 'Australia/Sydney' as const,
    date: input.date,
    selectedAccountIds: [...input.selectedAccountIds],
    provenance,
  }
  return issues.length
    ? { ...result, status: 'UNAVAILABLE' as const, issues }
    : {
        ...result,
        status: 'AVAILABLE' as const,
        totalValueAud: total.toFixed(),
      }
}
