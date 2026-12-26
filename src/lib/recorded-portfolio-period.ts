import { readHistoricalAccountInventoryLocked } from './historical-account-inventory.js'
import { prisma } from './prisma.js'
import { readRecordedCapitalFlowsLocked } from './recorded-capital-flows.js'

/** Caller must provide an active transaction; locks remain held until it ends. */
export async function readRecordedPortfolioPeriodLocked(
  db: Parameters<typeof readRecordedCapitalFlowsLocked>[0],
  userId: string,
  selectedAccountIds: string[],
  fromDate: string,
  toDate: string
) {
  const flows = await readRecordedCapitalFlowsLocked(
    db,
    userId,
    selectedAccountIds,
    fromDate,
    toDate
  )
  const accounts = []
  for (const account of flows.accounts) {
    const opening = (
      await readHistoricalAccountInventoryLocked(
        db,
        userId,
        account.accountId,
        fromDate
      )
    ).inventory
    const closing = (
      await readHistoricalAccountInventoryLocked(
        db,
        userId,
        account.accountId,
        toDate
      )
    ).inventory
    if (
      [opening, closing].some(
        (inventory) =>
          inventory.accountId !== account.accountId ||
          inventory.openingStatementId !== account.openingStatementId ||
          inventory.sourceFingerprint !== account.sourceFingerprint ||
          inventory.auditNumber !== account.auditNumber
      ) ||
      opening.date !== fromDate ||
      closing.date !== toDate
    )
      throw Object.assign(
        new Error('Recorded portfolio period has inconsistent account heads'),
        { name: 'Accounting Conflict', status: 409 }
      )
    accounts.push({ accountId: account.accountId, opening, closing })
  }
  return {
    methodology: 'recorded-portfolio-period-v1' as const,
    sourceVerification: 'RECORDED_LEDGER_ONLY' as const,
    boundary: 'END_OF_DAY' as const,
    timezone: 'Australia/Sydney' as const,
    fromDate,
    toDate,
    accounts,
    flows,
  }
}

/** Internal inventory and native-currency flows, not a valuation or return. */
export async function readRecordedPortfolioPeriod(
  userId: string,
  selectedAccountIds: string[],
  fromDate: string,
  toDate: string
) {
  return prisma.$transaction(
    (db) =>
      readRecordedPortfolioPeriodLocked(
        db,
        userId,
        selectedAccountIds,
        fromDate,
        toDate
      ),
    { isolationLevel: 'ReadCommitted', timeout: 20000, maxWait: 5000 }
  )
}
