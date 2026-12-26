import { createHash } from 'node:crypto'
import { sydneyCalendarDate } from './accounting-preview.js'
import { prepareCashRevision } from './cash-revisions.js'
import {
  readHistoricalAccountInventoryLocked,
  type HistoricalAccountInventory,
} from './historical-account-inventory.js'
import {
  calculateHistoricalAccountValuation,
  type HistoricalValuationInputs,
} from './historical-account-valuation.js'
import { prisma } from './prisma.js'

type LockedSnapshot = Awaited<
  ReturnType<typeof readHistoricalAccountInventoryLocked>
>
type Revision = NonNullable<
  Awaited<ReturnType<typeof prisma.accountValuationRevision.findFirst>>
>
type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

function conflict(message: string): never {
  throw Object.assign(new Error(message), {
    name: 'Accounting Conflict',
    status: 409,
  })
}

function compareKeys(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean')
    return JSON.stringify(value)
  if (typeof value === 'number' && Number.isFinite(value))
    return JSON.stringify(value)
  if (Array.isArray(value))
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value).sort(([a], [b]) => compareKeys(a, b))
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(',')}}`
  }
  throw new Error('Historical valuation contains non-JSON input')
}

function hash(value: unknown) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex')
}

function toJsonValue(value: unknown): JsonValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
    return value
  if (Array.isArray(value)) return value.map(toJsonValue)
  if (typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, toJsonValue(item)])
    )
  throw new Error('Historical valuation contains non-JSON data')
}

function toJsonObject(value: object): { [key: string]: JsonValue } {
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, toJsonValue(item)])
  )
}

function inventoryHash(inventory: HistoricalAccountInventory) {
  return hash({
    accountId: inventory.accountId,
    date: inventory.date,
    boundary: inventory.boundary,
    timezone: inventory.timezone,
    openingStatementId: inventory.openingStatementId,
    holdings: [...inventory.holdings].sort((a, b) =>
      compareKeys(a.assetId, b.assetId)
    ),
    cash: [...inventory.cash].sort((a, b) =>
      compareKeys(a.currency, b.currency)
    ),
  })
}

function requestHash(date: string, inputs: HistoricalValuationInputs) {
  return hash({
    date,
    prices: [...inputs.prices].sort((a, b) =>
      compareKeys(a.assetId, b.assetId)
    ),
    fx: [...inputs.fx].sort((a, b) => compareKeys(a.currency, b.currency)),
  })
}

function impacts(snapshot: LockedSnapshot) {
  const events: { number: number; date: string }[] = []
  for (const audit of snapshot.state.history.executionAudits) {
    const before = sydneyCalendarDate(new Date(audit.before.date))
    const after = sydneyCalendarDate(new Date(audit.after.date))
    events.push({ number: audit.number, date: before < after ? before : after })
  }
  for (const operation of snapshot.state.cashLedgerOps) {
    let previous = operation.effectiveDate.toISOString().slice(0, 10)
    events.push({ number: operation.auditNumber, date: previous })
    for (const revision of operation.revisions) {
      const replacement = prepareCashRevision(revision.request).request
        .replacement
      const next = replacement?.effectiveDate ?? previous
      events.push({
        number: revision.auditNumber,
        date: previous < next ? previous : next,
      })
      previous = next
    }
  }
  for (const action of snapshot.splitHistory.actions) {
    if (action.auditNumber === null) continue
    const date = action.effectiveDate.toISOString().slice(0, 10)
    events.push({ number: action.auditNumber, date })
    if (action.reversal)
      events.push({ number: action.reversal.auditNumber, date })
  }
  const numbers = new Set(events.map((event) => event.number))
  if (
    numbers.size !== snapshot.state.auditEventCount ||
    events.length !== numbers.size ||
    events.some(
      (event) =>
        !Number.isSafeInteger(event.number) ||
        event.number < 1 ||
        event.number > snapshot.state.auditEventCount
    )
  )
    conflict('Historical valuation cannot verify account audit continuity')
  return events
}

function revisionStatus(
  revision: Revision,
  latest: Revision,
  snapshot: LockedSnapshot
) {
  if (revision.version !== latest.version) return 'SUPERSEDED' as const
  const { inventory, state } = snapshot
  if (
    !Number.isSafeInteger(revision.auditNumber) ||
    revision.auditNumber < 0 ||
    revision.auditNumber > state.auditEventCount
  )
    conflict('Historical valuation revision has an invalid audit head')
  const laterEvents = impacts(snapshot).filter(
    (event) => event.number > revision.auditNumber
  )
  const stale =
    revision.openingStatementId !== inventory.openingStatementId ||
    revision.inventoryHash !== inventoryHash(inventory) ||
    (revision.auditNumber === state.auditEventCount &&
      revision.sourceFingerprint !== inventory.sourceFingerprint) ||
    laterEvents.some((event) => event.date <= inventory.date)
  return stale ? ('STALE' as const) : ('CURRENT' as const)
}

export async function saveHistoricalValuationRevision(
  userId: string,
  accountId: string,
  date: string,
  idempotencyKey: string,
  inputs: HistoricalValuationInputs
) {
  if (
    !idempotencyKey ||
    idempotencyKey !== idempotencyKey.trim() ||
    idempotencyKey.length > 200
  )
    throw Object.assign(new Error('Invalid valuation idempotency key'), {
      name: 'Validation Error',
      status: 400,
    })
  return writeHistoricalValuationRevision(
    userId,
    accountId,
    date,
    inputs,
    idempotencyKey
  )
}

export async function ensureHistoricalValuationRevision(
  userId: string,
  accountId: string,
  date: string,
  inputs: HistoricalValuationInputs,
  options?: {
    preserveSuppliedInputs: boolean
    expectedOpening?: { id: string; date: string }
  }
) {
  return writeHistoricalValuationRevision(
    userId,
    accountId,
    date,
    inputs,
    undefined,
    options
  )
}

async function writeHistoricalValuationRevision(
  userId: string,
  accountId: string,
  date: string,
  inputs: HistoricalValuationInputs,
  explicitKey?: string,
  options?: {
    preserveSuppliedInputs: boolean
    expectedOpening?: { id: string; date: string }
  }
) {
  const requestedHash = requestHash(date, inputs)
  return prisma.$transaction(
    async (db) => {
      const snapshot = await readHistoricalAccountInventoryLocked(
        db,
        userId,
        accountId,
        date
      )
      if (
        options?.expectedOpening &&
        (snapshot.inventory.openingStatementId !== options.expectedOpening.id ||
          snapshot.state.openingDate !== options.expectedOpening.date)
      )
        conflict('Historical valuation opening changed from the fixture scope')
      impacts(snapshot)
      const valuationDate = new Date(`${date}T00:00:00.000Z`)
      const latest = await db.accountValuationRevision.findFirst({
        where: { accountId, valuationDate },
        orderBy: { version: 'desc' },
      })
      if (
        options?.preserveSuppliedInputs &&
        inputs.prices.length === 0 &&
        inputs.fx.length === 0 &&
        latest &&
        latest.requestHash !== requestedHash
      )
        conflict('An unavailable-source job cannot replace supplied inputs')
      const currentInventoryHash = inventoryHash(snapshot.inventory)
      const matchesCurrent =
        latest &&
        latest.requestHash === requestedHash &&
        latest.inventoryHash === currentInventoryHash &&
        revisionStatus(latest, latest, snapshot) === 'CURRENT'
      if (!explicitKey && matchesCurrent)
        return { revision: latest, status: 'CURRENT' as const, reused: true }
      const idempotencyKey =
        explicitKey ??
        `scheduled:${hash({
          date,
          requestHash: requestedHash,
          version: (latest?.version ?? 0) + 1,
        })}`
      const prior = await db.accountValuationRevision.findUnique({
        where: { accountId_idempotencyKey: { accountId, idempotencyKey } },
      })
      if (prior) {
        if (prior.requestHash !== requestedHash || !latest)
          conflict('Valuation idempotency key was used for a different request')
        return {
          revision: prior,
          status: revisionStatus(prior, latest, snapshot),
          reused: true,
        }
      }
      if (matchesCurrent)
        conflict(
          'This current valuation already exists; retry its original key'
        )
      const result = calculateHistoricalAccountValuation(
        snapshot.inventory,
        inputs
      )
      const revision = await db.accountValuationRevision.create({
        data: {
          accountId,
          valuationDate,
          version: (latest?.version ?? 0) + 1,
          idempotencyKey,
          requestHash: requestedHash,
          inventoryHash: currentInventoryHash,
          openingStatementId: snapshot.inventory.openingStatementId,
          sourceFingerprint: snapshot.inventory.sourceFingerprint,
          auditNumber: snapshot.inventory.auditNumber,
          methodologyVersion: result.methodologyVersion,
          result: toJsonObject({ ...result, suppliedInputs: inputs }),
        },
      })
      return { revision, status: 'CURRENT' as const, reused: false }
    },
    { isolationLevel: 'ReadCommitted', timeout: 20000, maxWait: 5000 }
  )
}

/** Caller must provide an active transaction; account locks remain held until it ends. */
export async function readLatestHistoricalValuationRevisionLocked(
  db: Parameters<typeof readHistoricalAccountInventoryLocked>[0] &
    Pick<typeof prisma, 'accountValuationRevision'>,
  userId: string,
  accountId: string,
  date: string
) {
  const snapshot = await readHistoricalAccountInventoryLocked(
    db,
    userId,
    accountId,
    date
  )
  const latest = await db.accountValuationRevision.findFirst({
    where: {
      accountId,
      valuationDate: new Date(`${date}T00:00:00.000Z`),
    },
    orderBy: { version: 'desc' },
  })
  return {
    inventory: snapshot.inventory,
    openingDate: snapshot.state.openingDate,
    reviewedAsOfDate: snapshot.state.sourceObservationDate,
    valuation: latest
      ? { revision: latest, status: revisionStatus(latest, latest, snapshot) }
      : null,
  }
}

export async function readLatestHistoricalValuationRevision(
  userId: string,
  accountId: string,
  date: string
) {
  return prisma.$transaction(
    async (db) => {
      const { valuation } = await readLatestHistoricalValuationRevisionLocked(
        db,
        userId,
        accountId,
        date
      )
      return valuation
    },
    { isolationLevel: 'ReadCommitted', timeout: 20000, maxWait: 5000 }
  )
}
