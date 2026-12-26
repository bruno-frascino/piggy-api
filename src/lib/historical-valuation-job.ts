import { sydneyCalendarDate } from './accounting-preview.js'
import { isAccountingDate } from './accounting-values.js'
import type { HistoricalValuationInputs } from './historical-account-valuation.js'
import { ensureHistoricalValuationRevision } from './historical-valuation-revisions.js'
import { prisma } from './prisma.js'

const DAY_MS = 86_400_000
const MAX_DAYS = 31
const MAX_ATTEMPTS = 1000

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
    !isAccountingDate(from) ||
    !isAccountingDate(to) ||
    from > to ||
    to >= sydneyCalendarDate(new Date()) ||
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      DAY_MS >=
      MAX_DAYS ||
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
        const inputs = await readFixtureObservations({
          accountId: account.id,
          date,
        })
        const saved = await ensureHistoricalValuationRevision(
          account.userId,
          account.id,
          date,
          inputs,
          { preserveSuppliedInputs: true }
        )
        const value = saved.revision.result
        if (
          !value ||
          typeof value !== 'object' ||
          Array.isArray(value) ||
          (value.completeness !== 'COMPLETE' &&
            value.completeness !== 'INCOMPLETE')
        )
          throw new Error('Stored valuation has invalid completeness')
        if (value.completeness === 'INCOMPLETE') result.incomplete++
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
