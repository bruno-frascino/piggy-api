import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  lock: vi.fn(),
  read: vi.fn(),
  transaction: vi.fn(),
  inTransaction: false,
}))

vi.mock('./prisma.js', () => ({
  prisma: {
    $transaction: async (callback: (db: unknown) => unknown) => {
      mocks.transaction()
      mocks.inTransaction = true
      try {
        return await callback({})
      } finally {
        mocks.inTransaction = false
      }
    },
  },
}))
vi.mock('./account-lock.js', () => ({
  lockOwnedTradingAccount: mocks.lock,
}))
vi.mock('./historical-valuation-revisions.js', () => ({
  readLatestHistoricalValuationRevisionLocked: mocks.read,
}))

import { readRecordedFixtureValuationAggregate } from './recorded-fixture-valuation-aggregate.js'

const date = '2026-10-03'

function stored(accountId: string, value: string) {
  const inventory = {
    accountId,
    date,
    boundary: 'END_OF_DAY',
    timezone: 'Australia/Sydney',
    openingStatementId: `opening-${accountId}`,
    sourceFingerprint: `source-${accountId}`,
    auditNumber: 1,
  }
  return {
    inventory,
    reviewedAsOfDate: '2026-10-09',
    valuation: {
      status: 'CURRENT',
      revision: {
        id: `revision-${accountId}`,
        accountId,
        valuationDate: new Date(`${date}T00:00:00.000Z`),
        methodologyVersion: 'aud-historical-calculation-v1',
        openingStatementId: inventory.openingStatementId,
        sourceFingerprint: inventory.sourceFingerprint,
        auditNumber: inventory.auditNumber,
        result: {
          ...inventory,
          reportingCurrency: 'AUD',
          methodologyVersion: 'aud-historical-calculation-v1',
          inputVerification: 'CALLER_ASSERTED',
          completeness: 'COMPLETE',
          totalValueAud: value,
        },
      },
    },
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-10T00:00:00Z'))
  mocks.lock.mockImplementation(async () => {
    expect(mocks.inTransaction).toBe(true)
  })
  mocks.read.mockImplementation(async (_db, _user, accountId) => {
    expect(mocks.inTransaction).toBe(true)
    return stored(accountId, accountId === 'a' ? '10' : '2.5')
  })
})

afterEach(() => vi.useRealTimers())

describe('recorded fixture valuation aggregation', () => {
  it('locks the selected scope in order and aggregates current revisions under one transaction', async () => {
    expect(
      await readRecordedFixtureValuationAggregate('user', ['b', 'a'], date)
    ).toMatchObject({
      status: 'AVAILABLE',
      inputVerification: 'CALLER_ASSERTED',
      totalValueAud: '12.5',
      selectedAccountIds: ['a', 'b'],
      provenance: [
        { accountId: 'a', revisionId: 'revision-a' },
        { accountId: 'b', revisionId: 'revision-b' },
      ],
      accounts: [
        { accountId: 'a', sourceFingerprint: 'source-a', auditNumber: 1 },
        { accountId: 'b', sourceFingerprint: 'source-b', auditNumber: 1 },
      ],
    })
    expect(mocks.lock.mock.calls.map((call) => call[2])).toEqual(['a', 'b'])
    expect(mocks.lock.mock.invocationCallOrder[1]).toBeLessThan(
      mocks.read.mock.invocationCallOrder[0]
    )
  })

  it('returns no total for missing, stale or incomplete revisions', async () => {
    for (const [valuation, reason] of [
      [null, 'MISSING_ACCOUNT'],
      [{ ...stored('b', '2').valuation, status: 'STALE' }, 'STALE_REVISION'],
      [
        {
          ...stored('b', '2').valuation,
          revision: {
            ...stored('b', '2').valuation.revision,
            result: {
              ...stored('b', '2').valuation.revision.result,
              completeness: 'INCOMPLETE',
              totalValueAud: null,
            },
          },
        },
        'INCOMPLETE_VALUATION',
      ],
    ] as const) {
      mocks.read.mockImplementation(async (_db, _user, accountId) => ({
        ...stored(accountId, '10'),
        ...(accountId === 'b' ? { valuation } : {}),
      }))
      const result = await readRecordedFixtureValuationAggregate(
        'user',
        ['a', 'b'],
        date
      )
      expect(result).toMatchObject({
        status: 'UNAVAILABLE',
        issues: [{ accountId: 'b', reason }],
      })
      expect(result).not.toHaveProperty('totalValueAud')
    }
  })

  it('rejects inconsistent retained metadata and account heads', async () => {
    const badResult = stored('a', '10')
    badResult.valuation.revision.result.sourceFingerprint = 'other'
    mocks.read.mockResolvedValueOnce(badResult)
    await expect(
      readRecordedFixtureValuationAggregate('user', ['a'], date)
    ).rejects.toMatchObject({ status: 409 })

    const badHead = stored('a', '10')
    badHead.inventory.accountId = 'other'
    mocks.read.mockResolvedValueOnce(badHead)
    await expect(
      readRecordedFixtureValuationAggregate('user', ['a'], date)
    ).rejects.toMatchObject({ status: 409 })

    mocks.read.mockResolvedValueOnce({
      ...stored('a', '10'),
      reviewedAsOfDate: '2026-10-02',
    })
    await expect(
      readRecordedFixtureValuationAggregate('user', ['a'], date)
    ).rejects.toMatchObject({ status: 409 })
  })

  it('rejects invalid scope and dates before taking locks', async () => {
    for (const [scope, day] of [
      [[], date],
      [['a', 'a'], date],
      [[' a'], date],
      [Array.from({ length: 21 }, (_, index) => String(index)), date],
      [['a'], '2026-10-10'],
      [['a'], 'invalid'],
    ] as const) {
      await expect(
        readRecordedFixtureValuationAggregate('user', [...scope], day)
      ).rejects.toMatchObject({ status: 400 })
    }
    expect(mocks.lock).not.toHaveBeenCalled()
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('propagates ownership and source failures without a partial result', async () => {
    mocks.lock.mockRejectedValueOnce(
      Object.assign(new Error('Not found'), { status: 404 })
    )
    await expect(
      readRecordedFixtureValuationAggregate('user', ['a'], date)
    ).rejects.toMatchObject({ status: 404 })
    mocks.read.mockRejectedValueOnce(new Error('Source incomplete'))
    await expect(
      readRecordedFixtureValuationAggregate('user', ['a'], date)
    ).rejects.toThrow('Source incomplete')
  })
})
