import { createHash } from 'node:crypto'
import { sydneyCalendarDate } from './accounting-preview.js'
import { isAccountingDate } from './accounting-values.js'
import type { HistoricalValuationInputs } from './historical-account-valuation.js'
import {
  ensureHistoricalValuationRevision,
  readLatestHistoricalValuationRevisionLocked,
} from './historical-valuation-revisions.js'
import { prisma } from './prisma.js'

const DAY_MS = 86_400_000
const MAX_DAYS = 31
const MAX_ATTEMPTS = 1000
const MAX_SCOPE_ACCOUNTS = 1000

interface ValuationJobOptions {
  from: string
  to: string
  afterAccountId?: string
  limit?: number
}

type FixtureObservationReader = (selection: {
  accountId: string
  date: string
}) => HistoricalValuationInputs | Promise<HistoricalValuationInputs>

interface FixtureScopeAccount {
  accountId: string
  userId: string
  openingStatementId: string
  openingDate: string
}

interface FixtureValuationScope {
  methodology: 'fixture-fixed-valuation-scope-v1'
  from: string
  to: string
  accounts: FixtureScopeAccount[]
}

interface FixtureScopeCursor {
  scopeId: string
  offset: number
}

interface FixtureBatchInput {
  scope: FixtureValuationScope
  cursor?: FixtureScopeCursor
  limit?: number
}

type FixtureReconciliationStatus =
  | 'OUTSIDE_REVIEWED_SOURCE'
  | 'MISSING'
  | 'STALE'
  | 'INCOMPLETE'
  | 'CURRENT_COMPLETE'

interface FixtureReconciliationReport {
  scopeId: string
  scopeVerification: 'CALLER_ASSERTED'
  consistency: 'PER_ACCOUNT_OBSERVATION'
  totalTasks: number
  observations: {
    date: string
    accountId: string
    status: FixtureReconciliationStatus
  }[]
  failures: { date: string; accountId: string; error: string }[]
}

function validRange(from: string, to: string) {
  return (
    isAccountingDate(from) &&
    isAccountingDate(to) &&
    from <= to &&
    to < sydneyCalendarDate(new Date()) &&
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS <
      MAX_DAYS
  )
}

function nextDay(date: string) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + DAY_MS)
    .toISOString()
    .slice(0, 10)
}

async function assertFixtureDatabase() {
  const connectionString = process.env.DATABASE_URL
  if (
    process.env.NODE_ENV !== 'test' ||
    !connectionString ||
    !URL.canParse(connectionString)
  )
    throw new Error('Historical valuation jobs require a local test database')
  const url = new URL(connectionString)
  const database = url.pathname.slice(1)
  const parameters = [...url.searchParams]
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    !/^[a-zA-Z0-9_-]+$/.test(database) ||
    !/(?:^|[_-])(?:test|fixture)(?:$|[_-])/i.test(database) ||
    parameters.length > 1 ||
    parameters.some(([key, value]) => key !== 'schema' || value !== 'public')
  )
    throw new Error('Historical valuation jobs require a local test database')
  const databases = await prisma.$queryRaw<{ name: string }[]>`
    SELECT current_database() AS name
  `
  if (databases.length !== 1 || databases[0].name !== database)
    throw new Error(
      'Historical valuation job database does not match the test target'
    )
}

async function evaluateFixtureValuation(
  userId: string,
  accountId: string,
  date: string,
  readFixtureObservations: FixtureObservationReader,
  expectedOpening?: { id: string; date: string }
) {
  const inputs = await readFixtureObservations({ accountId, date })
  const saved = await ensureHistoricalValuationRevision(
    userId,
    accountId,
    date,
    inputs,
    {
      preserveSuppliedInputs: true,
      ...(expectedOpening ? { expectedOpening } : {}),
    }
  )
  return {
    reused: saved.reused,
    completeness: storedCompleteness(saved.revision.result),
  }
}

function storedCompleteness(value: unknown) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !('completeness' in value) ||
    (value.completeness !== 'COMPLETE' && value.completeness !== 'INCOMPLETE')
  )
    throw new Error('Stored valuation has invalid completeness')
  return value.completeness
}

export async function runHistoricalValuationJob(
  options: ValuationJobOptions,
  readFixtureObservations: FixtureObservationReader = () => ({
    prices: [],
    fx: [],
  })
) {
  const { from, to, afterAccountId } = options
  const limit = options.limit ?? MAX_ATTEMPTS
  if (
    !validRange(from, to) ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > MAX_ATTEMPTS ||
    (afterAccountId !== undefined &&
      (!afterAccountId || afterAccountId !== afterAccountId.trim()))
  )
    throw new Error('Invalid historical valuation job range or limit')

  await assertFixtureDatabase()
  const result: {
    attempted: number
    created: number
    reused: number
    incomplete: number
    failures: { date: string; accountId: string; error: string }[]
    continuation: { date: string; afterAccountId?: string } | null
    retry: ValuationJobOptions | null
  } = {
    attempted: 0,
    created: 0,
    reused: 0,
    incomplete: 0,
    failures: [],
    continuation: null,
    retry: null,
  }
  let date = from
  let after = afterAccountId
  while (date <= to) {
    const remaining = limit - result.attempted
    const accounts = await prisma.tradingAccount.findMany({
      where: {
        status: 'ACTIVE',
        isDemo: false,
        user: { deletedAt: null },
        ...(after ? { id: { gt: after } } : {}),
        cashLedger: {
          is: {
            state: 'ACTIVE',
            openingStatement: {
              is: {
                state: 'CONFIRMED',
                openingDate: { lte: new Date(`${date}T00:00:00Z`) },
              },
            },
          },
        },
      },
      orderBy: { id: 'asc' },
      take: remaining + 1,
      select: { id: true, userId: true },
    })
    const batch = accounts.slice(0, remaining)
    for (const account of batch) {
      result.attempted++
      try {
        const saved = await evaluateFixtureValuation(
          account.userId,
          account.id,
          date,
          readFixtureObservations
        )
        if (saved.completeness === 'INCOMPLETE') result.incomplete++
        if (saved.reused) result.reused++
        else result.created++
      } catch (error: unknown) {
        result.failures.push({
          date,
          accountId: account.id,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }
    if (accounts.length > remaining) {
      result.continuation = {
        date,
        afterAccountId: batch[batch.length - 1].id,
      }
      break
    }
    if (result.attempted === limit && date < to) {
      result.continuation = { date: nextDay(date) }
      break
    }
    date = nextDay(date)
    after = undefined
  }
  if (result.failures.length) {
    result.continuation = null
    result.retry = {
      from,
      to,
      ...(afterAccountId !== undefined ? { afterAccountId } : {}),
      limit,
    }
  }
  return result
}

/** Captures a bounded fixture scope; this does not prove population completeness. */
export async function captureFixtureValuationScope(from: string, to: string) {
  if (!validRange(from, to))
    throw new Error('Invalid historical valuation fixture scope range')
  await assertFixtureDatabase()
  const rows = await prisma.$transaction(
    (db) =>
      db.tradingAccount.findMany({
        where: {
          status: 'ACTIVE',
          isDemo: false,
          user: { deletedAt: null },
          cashLedger: {
            is: {
              state: 'ACTIVE',
              openingStatement: {
                is: {
                  state: 'CONFIRMED',
                  openingDate: { lte: new Date(`${to}T00:00:00Z`) },
                },
              },
            },
          },
        },
        orderBy: { id: 'asc' },
        take: MAX_SCOPE_ACCOUNTS + 1,
        select: {
          id: true,
          userId: true,
          cashLedger: {
            select: {
              openingStatement: { select: { id: true, openingDate: true } },
            },
          },
        },
      }),
    { isolationLevel: 'RepeatableRead', timeout: 20000, maxWait: 5000 }
  )
  if (rows.length > MAX_SCOPE_ACCOUNTS)
    throw new Error('Fixture valuation scope exceeds the account limit')
  const accounts = rows.map((row) => {
    if (!row.cashLedger)
      throw new Error('Fixture valuation scope contains an invalid ledger')
    return {
      accountId: row.id,
      userId: row.userId,
      openingStatementId: row.cashLedger.openingStatement.id,
      openingDate: row.cashLedger.openingStatement.openingDate
        .toISOString()
        .slice(0, 10),
    }
  })
  accounts.sort((a, b) =>
    a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0
  )
  return fixtureScope({
    methodology: 'fixture-fixed-valuation-scope-v1' as const,
    from,
    to,
    accounts,
  })
}

function fixtureScope(scope: FixtureValuationScope) {
  if (
    scope.methodology !== 'fixture-fixed-valuation-scope-v1' ||
    !validRange(scope.from, scope.to) ||
    !Array.isArray(scope.accounts) ||
    scope.accounts.length > MAX_SCOPE_ACCOUNTS
  )
    throw new Error('Invalid historical valuation fixture scope')
  const accounts: FixtureScopeAccount[] = []
  const openingIds = new Set<string>()
  for (const account of scope.accounts) {
    if (
      [account.accountId, account.userId, account.openingStatementId].some(
        (id) =>
          typeof id !== 'string' ||
          id.length === 0 ||
          id.length > 200 ||
          id.trim() !== id
      ) ||
      !isAccountingDate(account.openingDate) ||
      account.openingDate > scope.to ||
      (accounts.length > 0 &&
        accounts[accounts.length - 1].accountId >= account.accountId) ||
      openingIds.has(account.openingStatementId)
    )
      throw new Error('Invalid historical valuation fixture scope account')
    openingIds.add(account.openingStatementId)
    accounts.push({
      accountId: account.accountId,
      userId: account.userId,
      openingStatementId: account.openingStatementId,
      openingDate: account.openingDate,
    })
  }
  return {
    methodology: scope.methodology,
    from: scope.from,
    to: scope.to,
    accounts,
  }
}

function fixtureBatchPage(input: FixtureBatchInput, reconciliation = false) {
  const scope = fixtureScope(input.scope)
  const hash = createHash('sha256')
  if (reconciliation) hash.update('fixture-valuation-reconciliation-v1:')
  const scopeId = hash.update(JSON.stringify(scope)).digest('hex')
  const limit = input.limit ?? MAX_ATTEMPTS
  const offset = input.cursor === undefined ? 0 : input.cursor.offset
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > MAX_ATTEMPTS ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    (input.cursor !== undefined && input.cursor.scopeId !== scopeId)
  )
    throw new Error('Invalid historical valuation fixture cursor or limit')
  const tasks: Array<{ date: string; account: FixtureScopeAccount }> = []
  for (let date = scope.from; date <= scope.to; date = nextDay(date))
    for (const account of scope.accounts)
      if (account.openingDate <= date) tasks.push({ date, account })
  if (offset > tasks.length)
    throw new Error('Invalid historical valuation fixture cursor or limit')
  return {
    scopeId,
    limit,
    offset,
    totalTasks: tasks.length,
    tasks,
    page: tasks.slice(offset, offset + limit),
  }
}

/** Processes a caller-retained fixture scope; no live population coverage is implied. */
export async function runFixedFixtureValuationBatch(
  input: FixtureBatchInput,
  readFixtureObservations: FixtureObservationReader = () => ({
    prices: [],
    fx: [],
  })
) {
  const { scopeId, limit, offset, totalTasks, page } = fixtureBatchPage(input)
  await assertFixtureDatabase()
  const result: {
    scopeId: string
    scopeVerification: 'CALLER_ASSERTED'
    totalTasks: number
    attempted: number
    created: number
    reused: number
    incomplete: number
    failures: { date: string; accountId: string; error: string }[]
    continuation: FixtureScopeCursor | null
    retry: { cursor: FixtureScopeCursor; limit: number } | null
  } = {
    scopeId,
    scopeVerification: 'CALLER_ASSERTED',
    totalTasks,
    attempted: 0,
    created: 0,
    reused: 0,
    incomplete: 0,
    failures: [],
    continuation: null,
    retry: null,
  }
  for (const { date, account } of page) {
    result.attempted++
    try {
      const saved = await evaluateFixtureValuation(
        account.userId,
        account.accountId,
        date,
        readFixtureObservations,
        { id: account.openingStatementId, date: account.openingDate }
      )
      if (saved.completeness === 'INCOMPLETE') result.incomplete++
      if (saved.reused) result.reused++
      else result.created++
    } catch (error: unknown) {
      result.failures.push({
        date,
        accountId: account.accountId,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  if (result.failures.length)
    result.retry = { cursor: { scopeId, offset }, limit }
  else if (offset + page.length < totalTasks)
    result.continuation = { scopeId, offset: offset + page.length }
  return result
}

/** Rechecks each fixture task independently; observations do not form an atomic snapshot. */
export async function reconcileFixedFixtureValuationBatch(
  input: FixtureBatchInput
) {
  const { scopeId, limit, offset, totalTasks, page } = fixtureBatchPage(
    input,
    true
  )
  await assertFixtureDatabase()
  const result: FixtureReconciliationReport & {
    continuation: FixtureScopeCursor | null
    retry: { cursor: FixtureScopeCursor; limit: number } | null
  } = {
    scopeId,
    scopeVerification: 'CALLER_ASSERTED',
    consistency: 'PER_ACCOUNT_OBSERVATION',
    totalTasks,
    observations: [],
    failures: [],
    continuation: null,
    retry: null,
  }
  for (const { date, account } of page) {
    try {
      const status = await prisma.$transaction(
        async (db) => {
          const current = await readLatestHistoricalValuationRevisionLocked(
            db,
            account.userId,
            account.accountId,
            date
          )
          if (
            current.inventory.openingStatementId !==
              account.openingStatementId ||
            current.openingDate !== account.openingDate
          )
            throw new Error(
              'Historical valuation opening changed from the fixture scope'
            )
          if (date > current.reviewedAsOfDate)
            return 'OUTSIDE_REVIEWED_SOURCE' as const
          if (!current.valuation) return 'MISSING' as const
          const completeness = storedCompleteness(
            current.valuation.revision.result
          )
          if (current.valuation.status === 'STALE') return 'STALE' as const
          if (current.valuation.status !== 'CURRENT')
            throw new Error('Latest valuation has an invalid revision status')
          return completeness === 'INCOMPLETE'
            ? ('INCOMPLETE' as const)
            : ('CURRENT_COMPLETE' as const)
        },
        { isolationLevel: 'ReadCommitted', timeout: 20000, maxWait: 5000 }
      )
      result.observations.push({ date, accountId: account.accountId, status })
    } catch (error: unknown) {
      result.failures.push({
        date,
        accountId: account.accountId,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  if (result.failures.length)
    result.retry = { cursor: { scopeId, offset }, limit }
  else if (offset + page.length < totalTasks)
    result.continuation = { scopeId, offset: offset + page.length }
  return result
}

/** Summarizes caller-retained fixture reports, not a simultaneous account snapshot. */
export function summarizeFixedFixtureReconciliation(
  scope: FixtureValuationScope,
  reports: FixtureReconciliationReport[]
) {
  const { scopeId, totalTasks, tasks } = fixtureBatchPage({ scope }, true)
  if (!Array.isArray(reports) || reports.length > Math.max(1, totalTasks))
    throw new Error('Invalid fixture reconciliation reports')
  const key = (date: string, accountId: string) =>
    JSON.stringify([date, accountId])
  const expected = new Set(
    tasks.map(({ date, account }) => key(date, account.accountId))
  )
  const seen = new Set<string>()
  const counts: Record<FixtureReconciliationStatus | 'FAILURE', number> = {
    OUTSIDE_REVIEWED_SOURCE: 0,
    MISSING: 0,
    STALE: 0,
    INCOMPLETE: 0,
    CURRENT_COMPLETE: 0,
    FAILURE: 0,
  }
  const statuses = new Set<string>([
    'OUTSIDE_REVIEWED_SOURCE',
    'MISSING',
    'STALE',
    'INCOMPLETE',
    'CURRENT_COMPLETE',
  ])
  for (const report of reports) {
    if (
      report.scopeId !== scopeId ||
      report.scopeVerification !== 'CALLER_ASSERTED' ||
      report.consistency !== 'PER_ACCOUNT_OBSERVATION' ||
      report.totalTasks !== totalTasks ||
      !Array.isArray(report.observations) ||
      !Array.isArray(report.failures) ||
      report.observations.length + report.failures.length > MAX_ATTEMPTS
    )
      throw new Error('Invalid fixture reconciliation report')
    for (const item of [...report.observations, ...report.failures]) {
      const task = key(item.date, item.accountId)
      if (!expected.has(task) || seen.has(task))
        throw new Error(
          'Fixture reconciliation report has unexpected or duplicate tasks'
        )
      if ('status' in item) {
        if (!statuses.has(item.status))
          throw new Error('Fixture reconciliation report has an invalid status')
        counts[item.status]++
      } else {
        if (typeof item.error !== 'string')
          throw new Error(
            'Fixture reconciliation report has an invalid failure'
          )
        counts.FAILURE++
      }
      seen.add(task)
    }
  }
  return {
    scopeId,
    scopeVerification: 'CALLER_ASSERTED' as const,
    reportVerification: 'CALLER_ASSERTED' as const,
    consistency: 'PER_ACCOUNT_OBSERVATION' as const,
    totalTasks,
    reportedTasks: seen.size,
    counts,
    notReported: tasks
      .filter(({ date, account }) => !seen.has(key(date, account.accountId)))
      .map(({ date, account }) => ({ date, accountId: account.accountId })),
  }
}
