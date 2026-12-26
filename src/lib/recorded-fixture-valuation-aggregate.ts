import { lockOwnedTradingAccount } from './account-lock.js'
import { sydneyCalendarDate } from './accounting-preview.js'
import { isAccountingDate } from './accounting-values.js'
import { aggregateFixtureValuations } from './fixture-valuation-aggregate.js'
import { readLatestHistoricalValuationRevisionLocked } from './historical-valuation-revisions.js'
import { prisma } from './prisma.js'
import { isRecordedAccountScope } from './recorded-account-scope.js'

type LockedValuation = NonNullable<
  Awaited<
    ReturnType<typeof readLatestHistoricalValuationRevisionLocked>
  >['valuation']
>
type FixtureValuation = Parameters<
  typeof aggregateFixtureValuations
>[0]['valuations'][number]

function fixtureRevision(
  accountId: string,
  date: string,
  valuation: LockedValuation
): FixtureValuation {
  const { revision, status } = valuation
  const result = revision.result
  if (
    !result ||
    typeof result !== 'object' ||
    Array.isArray(result) ||
    revision.accountId !== accountId ||
    revision.valuationDate.toISOString().slice(0, 10) !== date ||
    revision.methodologyVersion !== 'aud-historical-calculation-v1' ||
    result.accountId !== accountId ||
    result.date !== date ||
    result.openingStatementId !== revision.openingStatementId ||
    result.sourceFingerprint !== revision.sourceFingerprint ||
    result.auditNumber !== revision.auditNumber ||
    result.boundary !== 'END_OF_DAY' ||
    result.timezone !== 'Australia/Sydney' ||
    result.reportingCurrency !== 'AUD' ||
    result.methodologyVersion !== revision.methodologyVersion ||
    result.inputVerification !== 'CALLER_ASSERTED' ||
    (result.completeness !== 'COMPLETE' &&
      result.completeness !== 'INCOMPLETE') ||
    (result.totalValueAud !== null && typeof result.totalValueAud !== 'string')
  )
    throw Object.assign(
      new Error('Stored valuation identity is inconsistent'),
      {
        name: 'Accounting Conflict',
        status: 409,
      }
    )
  return {
    accountId,
    revisionId: revision.id,
    revisionStatus: status,
    accountEligibility: 'ELIGIBLE',
    date,
    boundary: result.boundary,
    timezone: result.timezone,
    reportingCurrency: result.reportingCurrency,
    methodologyVersion: result.methodologyVersion,
    inputVerification: result.inputVerification,
    completeness: result.completeness,
    totalValueAud: result.totalValueAud,
  }
}

function validateSelection(selectedAccountIds: string[], date: string) {
  if (
    !isRecordedAccountScope(selectedAccountIds) ||
    !isAccountingDate(date) ||
    date >= sydneyCalendarDate(new Date())
  )
    throw Object.assign(
      new Error(
        'Recorded valuation requires a completed day and account scope'
      ),
      { name: 'Validation Error', status: 400 }
    )
  return [...selectedAccountIds].sort()
}

/** Caller must provide an active transaction; locks remain held until it ends. */
export async function readRecordedFixtureValuationAggregateLocked(
  db: Parameters<typeof readLatestHistoricalValuationRevisionLocked>[0],
  userId: string,
  selectedAccountIds: string[],
  date: string
) {
  const accountIds = validateSelection(selectedAccountIds, date)
  for (const accountId of accountIds)
    await lockOwnedTradingAccount(db, userId, accountId)
  const valuations: FixtureValuation[] = []
  const accounts: Array<{
    accountId: string
    openingStatementId: string
    sourceFingerprint: string
    auditNumber: number
  }> = []
  for (const accountId of accountIds) {
    const { inventory, reviewedAsOfDate, valuation } =
      await readLatestHistoricalValuationRevisionLocked(
        db,
        userId,
        accountId,
        date
      )
    if (
      inventory.accountId !== accountId ||
      inventory.date !== date ||
      inventory.boundary !== 'END_OF_DAY' ||
      inventory.timezone !== 'Australia/Sydney'
    )
      throw Object.assign(
        new Error('Recorded valuation has an inconsistent account head'),
        { name: 'Accounting Conflict', status: 409 }
      )
    if (date > reviewedAsOfDate)
      throw Object.assign(
        new Error('Valuation date is outside the reviewed account history'),
        { name: 'Accounting Conflict', status: 409 }
      )
    accounts.push({
      accountId,
      openingStatementId: inventory.openingStatementId,
      sourceFingerprint: inventory.sourceFingerprint,
      auditNumber: inventory.auditNumber,
    })
    if (valuation) valuations.push(fixtureRevision(accountId, date, valuation))
  }
  return {
    ...aggregateFixtureValuations({
      date,
      selectedAccountIds: accountIds,
      valuations,
    }),
    accounts,
  }
}

/** Internal aggregation of caller-asserted fixture inputs, not verified market valuations. */
export async function readRecordedFixtureValuationAggregate(
  userId: string,
  selectedAccountIds: string[],
  date: string
) {
  validateSelection(selectedAccountIds, date)
  return prisma.$transaction(
    (db) =>
      readRecordedFixtureValuationAggregateLocked(
        db,
        userId,
        selectedAccountIds,
        date
      ),
    { isolationLevel: 'ReadCommitted', timeout: 20000, maxWait: 5000 }
  )
}
