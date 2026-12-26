import { prisma } from './prisma.js'
import { calculateRecordedFixtureXirr } from './recorded-fixture-xirr.js'
import { readRecordedFixtureValuationAggregateLocked } from './recorded-fixture-valuation-aggregate.js'
import { readRecordedPortfolioPeriodLocked } from './recorded-portfolio-period.js'

async function readRecordedFixturePortfolioSnapshotLocked(
  db: Parameters<typeof readRecordedFixtureValuationAggregateLocked>[0],
  userId: string,
  selectedAccountIds: string[],
  fromDate: string,
  toDate: string
) {
  const period = await readRecordedPortfolioPeriodLocked(
    db,
    userId,
    selectedAccountIds,
    fromDate,
    toDate
  )
  const opening = await readRecordedFixtureValuationAggregateLocked(
    db,
    userId,
    selectedAccountIds,
    fromDate
  )
  const closing = await readRecordedFixtureValuationAggregateLocked(
    db,
    userId,
    selectedAccountIds,
    toDate
  )
  const heads = period.flows.accounts
  for (const valuation of [opening, closing]) {
    if (
      valuation.accounts.length !== heads.length ||
      valuation.accounts.some((account, index) => {
        const head = heads[index]
        return (
          !head ||
          account.accountId !== head.accountId ||
          account.openingStatementId !== head.openingStatementId ||
          account.sourceFingerprint !== head.sourceFingerprint ||
          account.auditNumber !== head.auditNumber
        )
      })
    )
      throw Object.assign(
        new Error('Fixture portfolio snapshot has inconsistent account heads'),
        { name: 'Accounting Conflict', status: 409 }
      )
  }
  return {
    methodology: 'recorded-fixture-portfolio-snapshot-v1' as const,
    inputVerification: 'CALLER_ASSERTED' as const,
    valuationStatus:
      opening.status === 'AVAILABLE' && closing.status === 'AVAILABLE'
        ? ('AVAILABLE' as const)
        : ('UNAVAILABLE' as const),
    period,
    opening,
    closing,
  }
}

/** Internal caller-asserted fixture snapshot, not a verified valuation or return. */
export async function readRecordedFixturePortfolioSnapshot(
  userId: string,
  selectedAccountIds: string[],
  fromDate: string,
  toDate: string
) {
  const accountIds = [...selectedAccountIds]
  return prisma.$transaction(
    (db) =>
      readRecordedFixturePortfolioSnapshotLocked(
        db,
        userId,
        accountIds,
        fromDate,
        toDate
      ),
    { isolationLevel: 'ReadCommitted', timeout: 20000, maxWait: 5000 }
  )
}

/** Computes a fixture result while the snapshot's account locks are still held. */
export async function calculateRecordedFixtureXirrSnapshot(
  userId: string,
  selectedAccountIds: string[],
  fromDate: string,
  toDate: string,
  options?: Parameters<typeof calculateRecordedFixtureXirr>[1]
) {
  const accountIds = [...selectedAccountIds]
  const fixtureOptions =
    options === undefined ? undefined : globalThis.structuredClone(options)
  return prisma.$transaction(
    async (db) => {
      const snapshot = await readRecordedFixturePortfolioSnapshotLocked(
        db,
        userId,
        accountIds,
        fromDate,
        toDate
      )
      return {
        snapshot,
        xirr: calculateRecordedFixtureXirr(snapshot, fixtureOptions),
      }
    },
    { isolationLevel: 'ReadCommitted', timeout: 20000, maxWait: 5000 }
  )
}
