import { prisma } from './prisma.js'
import { readRecordedFixtureValuationAggregateLocked } from './recorded-fixture-valuation-aggregate.js'
import { readRecordedPortfolioPeriodLocked } from './recorded-portfolio-period.js'

/** Internal caller-asserted fixture snapshot, not a verified valuation or return. */
export async function readRecordedFixturePortfolioSnapshot(
  userId: string,
  selectedAccountIds: string[],
  fromDate: string,
  toDate: string
) {
  return prisma.$transaction(
    async (db) => {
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
            new Error(
              'Fixture portfolio snapshot has inconsistent account heads'
            ),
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
    },
    { isolationLevel: 'ReadCommitted', timeout: 20000, maxWait: 5000 }
  )
}
