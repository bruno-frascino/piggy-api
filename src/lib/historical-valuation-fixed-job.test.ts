import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  captureFixtureValuationScope,
  reconcileFixedFixtureValuationBatch,
  runFixedFixtureValuationBatch,
  summarizeFixedFixtureReconciliation,
} from './historical-valuation-job.js'

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  queryRaw: vi.fn(),
  ensure: vi.fn(),
  readLatest: vi.fn(),
}))

vi.mock('./prisma.js', () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
    $transaction: async (callback: (db: unknown) => unknown) =>
      callback({ tradingAccount: { findMany: mocks.findMany } }),
  },
}))
vi.mock('./historical-valuation-revisions.js', () => ({
  ensureHistoricalValuationRevision: mocks.ensure,
  readLatestHistoricalValuationRevisionLocked: mocks.readLatest,
}))

function row(id: string, openingDate: string) {
  return {
    id,
    userId: `owner-${id}`,
    cashLedger: {
      openingStatement: {
        id: `opening-${id}`,
        openingDate: new Date(`${openingDate}T00:00:00Z`),
      },
    },
  }
}

function scope() {
  return {
    methodology: 'fixture-fixed-valuation-scope-v1' as const,
    from: '2026-10-02',
    to: '2026-10-03',
    accounts: [
      {
        accountId: 'a',
        userId: 'owner-a',
        openingStatementId: 'opening-a',
        openingDate: '2026-10-02',
      },
      {
        accountId: 'b',
        userId: 'owner-b',
        openingStatementId: 'opening-b',
        openingDate: '2026-10-03',
      },
    ],
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-10T00:00:00Z'))
  vi.stubEnv('NODE_ENV', 'test')
  vi.stubEnv(
    'DATABASE_URL',
    'postgresql://fixture@127.0.0.1:5432/valuation_test?schema=public'
  )
  mocks.queryRaw.mockResolvedValue([{ name: 'valuation_test' }])
  mocks.ensure.mockResolvedValue({
    reused: false,
    revision: { result: { completeness: 'INCOMPLETE' } },
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('fixed-scope fixture valuation batches', () => {
  it('captures sorted active real account openings in a bounded scope', async () => {
    mocks.findMany.mockResolvedValue([
      row('b', '2026-10-03'),
      row('a', '2026-10-02'),
    ])
    expect(
      await captureFixtureValuationScope('2026-10-02', '2026-10-03')
    ).toEqual(scope())
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 1001,
        where: expect.objectContaining({
          status: 'ACTIVE',
          isDemo: false,
          user: { deletedAt: null },
        }),
      })
    )
  })

  it('rejects invalid ranges, oversized scopes and inconsistent ledger rows', async () => {
    await expect(
      captureFixtureValuationScope('2026-10-03', '2026-10-02')
    ).rejects.toThrow('scope range')
    expect(mocks.queryRaw).not.toHaveBeenCalled()
    mocks.findMany.mockResolvedValueOnce(
      Array.from({ length: 1001 }, (_, index) => row(`a${index}`, '2026-10-02'))
    )
    await expect(
      captureFixtureValuationScope('2026-10-02', '2026-10-03')
    ).rejects.toThrow('account limit')
    mocks.findMany.mockResolvedValueOnce([
      { ...row('a', '2026-10-02'), cashLedger: null },
    ])
    await expect(
      captureFixtureValuationScope('2026-10-02', '2026-10-03')
    ).rejects.toThrow('invalid ledger')
  })

  it('pages a fixed date-major worklist and enforces the captured opening', async () => {
    const fixed = scope()
    const first = await runFixedFixtureValuationBatch({
      scope: fixed,
      limit: 2,
    })
    expect(first).toMatchObject({
      scopeVerification: 'CALLER_ASSERTED',
      totalTasks: 3,
      attempted: 2,
      created: 2,
      incomplete: 2,
      continuation: { offset: 2, scopeId: first.scopeId },
      retry: null,
    })
    expect(mocks.ensure.mock.calls.map((call) => [call[1], call[2]])).toEqual([
      ['a', '2026-10-02'],
      ['a', '2026-10-03'],
    ])
    expect(mocks.ensure.mock.calls[0][4]).toEqual({
      preserveSuppliedInputs: true,
      expectedOpening: { id: 'opening-a', date: '2026-10-02' },
    })
    if (!first.continuation) throw new Error('Expected fixture continuation')
    const second = await runFixedFixtureValuationBatch({
      scope: fixed,
      cursor: first.continuation,
      limit: 2,
    })
    expect(second).toMatchObject({
      totalTasks: 3,
      attempted: 1,
      continuation: null,
      retry: null,
    })
    expect(mocks.ensure.mock.calls[2][1]).toBe('b')
  })

  it('retries the original page after a failure rather than exposing continuation', async () => {
    mocks.ensure
      .mockRejectedValueOnce(new Error('Opening changed'))
      .mockResolvedValue({
        reused: true,
        revision: { result: { completeness: 'COMPLETE' } },
      })
    const fixed = scope()
    const failed = await runFixedFixtureValuationBatch({
      scope: fixed,
      limit: 2,
    })
    expect(failed).toMatchObject({
      attempted: 2,
      reused: 1,
      failures: [
        { accountId: 'a', date: '2026-10-02', error: 'Opening changed' },
      ],
      continuation: null,
      retry: { cursor: { scopeId: failed.scopeId, offset: 0 }, limit: 2 },
    })
    if (!failed.retry) throw new Error('Expected fixture retry')
    expect(
      await runFixedFixtureValuationBatch({ scope: fixed, ...failed.retry })
    ).toMatchObject({
      attempted: 2,
      reused: 2,
      failures: [],
      continuation: { offset: 2 },
      retry: null,
    })
  })

  it('binds continuation to the retained scope and rejects invalid cursors', async () => {
    const fixed = scope()
    const first = await runFixedFixtureValuationBatch({
      scope: fixed,
      limit: 1,
    })
    if (!first.continuation) throw new Error('Expected fixture continuation')
    fixed.accounts[1].openingDate = '2026-10-02'
    await expect(
      runFixedFixtureValuationBatch({
        scope: fixed,
        cursor: first.continuation,
      })
    ).rejects.toThrow('cursor or limit')
    for (const offset of [-1, 4, 1.5]) {
      await expect(
        runFixedFixtureValuationBatch({
          scope: scope(),
          cursor: { scopeId: first.scopeId, offset },
        })
      ).rejects.toThrow('cursor or limit')
    }
  })

  it('reports an empty captured worklist without implying any completed valuation', async () => {
    const empty = { ...scope(), accounts: [] }
    expect(await runFixedFixtureValuationBatch({ scope: empty })).toMatchObject(
      {
        scopeVerification: 'CALLER_ASSERTED',
        totalTasks: 0,
        attempted: 0,
        created: 0,
        reused: 0,
        incomplete: 0,
        continuation: null,
        retry: null,
      }
    )
    expect(mocks.ensure).not.toHaveBeenCalled()
  })

  it('snapshots input scope before observations can mutate it', async () => {
    const fixed = scope()
    const reader = vi.fn(() => {
      fixed.accounts[0].openingStatementId = 'changed'
      return { prices: [], fx: [] }
    })
    const result = await runFixedFixtureValuationBatch(
      { scope: fixed, limit: 2 },
      reader
    )
    expect(result.attempted).toBe(2)
    expect(
      mocks.ensure.mock.calls.map((call) => call[4].expectedOpening.id)
    ).toEqual(['opening-a', 'opening-a'])
    if (!result.continuation) throw new Error('Expected fixture continuation')
    await expect(
      runFixedFixtureValuationBatch({
        scope: fixed,
        cursor: result.continuation,
      })
    ).rejects.toThrow('cursor or limit')
  })

  it('rejects unsorted, duplicated or invalid account identities before connecting', async () => {
    for (const accounts of [
      [scope().accounts[1], scope().accounts[0]],
      [scope().accounts[0], scope().accounts[0]],
      [{ ...scope().accounts[0], openingDate: '2026-10-04' }],
      [{ ...scope().accounts[0], userId: ' ' }],
      [
        scope().accounts[0],
        { ...scope().accounts[1], openingStatementId: 'opening-a' },
      ],
    ]) {
      await expect(
        runFixedFixtureValuationBatch({ scope: { ...scope(), accounts } })
      ).rejects.toThrow('scope account')
    }
    expect(mocks.queryRaw).not.toHaveBeenCalled()
  })

  it('does not access fixed scopes against a non-test database', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    await expect(
      captureFixtureValuationScope('2026-10-02', '2026-10-03')
    ).rejects.toThrow('local test database')
    await expect(
      runFixedFixtureValuationBatch({ scope: scope() })
    ).rejects.toThrow('local test database')
    await expect(
      reconcileFixedFixtureValuationBatch({ scope: scope() })
    ).rejects.toThrow('local test database')
    expect(mocks.findMany).not.toHaveBeenCalled()
    expect(mocks.ensure).not.toHaveBeenCalled()
  })

  describe('fixed-scope fixture valuation reconciliation', () => {
    function latest(
      valuation: { status: string; revision: { result: unknown } } | null,
      openingDate = '2026-10-02'
    ) {
      return {
        inventory: { openingStatementId: 'opening-a' },
        openingDate,
        reviewedAsOfDate: '2026-10-10',
        valuation,
      }
    }

    it('observes missing, stale and incomplete revisions without treating them as failures', async () => {
      mocks.readLatest
        .mockResolvedValueOnce(latest(null))
        .mockResolvedValueOnce(
          latest({
            status: 'STALE',
            revision: { result: { completeness: 'COMPLETE' } },
          })
        )
        .mockResolvedValueOnce({
          ...latest({
            status: 'CURRENT',
            revision: { result: { completeness: 'INCOMPLETE' } },
          }),
          inventory: { openingStatementId: 'opening-b' },
          openingDate: '2026-10-03',
        })
      const result = await reconcileFixedFixtureValuationBatch({
        scope: scope(),
      })
      expect(result).toMatchObject({
        scopeVerification: 'CALLER_ASSERTED',
        consistency: 'PER_ACCOUNT_OBSERVATION',
        totalTasks: 3,
        observations: [
          { accountId: 'a', date: '2026-10-02', status: 'MISSING' },
          { accountId: 'a', date: '2026-10-03', status: 'STALE' },
          { accountId: 'b', date: '2026-10-03', status: 'INCOMPLETE' },
        ],
        failures: [],
        continuation: null,
        retry: null,
      })
      expect(mocks.ensure).not.toHaveBeenCalled()
    })

    it('pages current results using cursors distinct from valuation writes', async () => {
      mocks.readLatest.mockResolvedValue(
        latest({
          status: 'CURRENT',
          revision: { result: { completeness: 'COMPLETE' } },
        })
      )
      const fixed = scope()
      const first = await reconcileFixedFixtureValuationBatch({
        scope: fixed,
        limit: 1,
      })
      expect(first.observations).toEqual([
        { accountId: 'a', date: '2026-10-02', status: 'CURRENT_COMPLETE' },
      ])
      if (!first.continuation) throw new Error('Expected reconciliation cursor')
      await expect(
        runFixedFixtureValuationBatch({
          scope: fixed,
          cursor: first.continuation,
        })
      ).rejects.toThrow('cursor or limit')
      const write = await runFixedFixtureValuationBatch({
        scope: fixed,
        limit: 1,
      })
      if (!write.continuation) throw new Error('Expected write cursor')
      await expect(
        reconcileFixedFixtureValuationBatch({
          scope: fixed,
          cursor: write.continuation,
        })
      ).rejects.toThrow('cursor or limit')
      const second = await reconcileFixedFixtureValuationBatch({
        scope: fixed,
        cursor: first.continuation,
        limit: 1,
      })
      expect(second.observations).toEqual([
        { accountId: 'a', date: '2026-10-03', status: 'CURRENT_COMPLETE' },
      ])
    })

    it('does not classify a valuation beyond the reviewed source boundary as complete', async () => {
      mocks.readLatest.mockResolvedValue({
        ...latest({
          status: 'CURRENT',
          revision: { result: { completeness: 'COMPLETE' } },
        }),
        reviewedAsOfDate: '2026-10-01',
      })
      const result = await reconcileFixedFixtureValuationBatch({
        scope: scope(),
        limit: 1,
      })
      expect(result.observations).toEqual([
        {
          accountId: 'a',
          date: '2026-10-02',
          status: 'OUTSIDE_REVIEWED_SOURCE',
        },
      ])
    })

    it('returns the original retry page for changed openings and invalid stored data', async () => {
      mocks.readLatest
        .mockResolvedValueOnce(latest(null, '2026-10-01'))
        .mockResolvedValueOnce(
          latest({ status: 'CURRENT', revision: { result: {} } })
        )
      const result = await reconcileFixedFixtureValuationBatch({
        scope: scope(),
        limit: 2,
      })
      expect(result).toMatchObject({
        observations: [],
        failures: [
          {
            accountId: 'a',
            date: '2026-10-02',
            error: expect.stringContaining('opening changed'),
          },
          {
            accountId: 'a',
            date: '2026-10-03',
            error: expect.stringContaining('invalid completeness'),
          },
        ],
        continuation: null,
        retry: { cursor: { scopeId: result.scopeId, offset: 0 }, limit: 2 },
      })
    })

    it('summarizes reported tasks without claiming simultaneous completeness', async () => {
      const fixed = scope()
      mocks.readLatest
        .mockResolvedValueOnce(
          latest({
            status: 'CURRENT',
            revision: { result: { completeness: 'COMPLETE' } },
          })
        )
        .mockResolvedValueOnce(latest(null))
      const first = await reconcileFixedFixtureValuationBatch({
        scope: fixed,
        limit: 1,
      })
      if (!first.continuation) throw new Error('Expected reconciliation cursor')
      const second = await reconcileFixedFixtureValuationBatch({
        scope: fixed,
        cursor: first.continuation,
        limit: 1,
      })
      expect(
        summarizeFixedFixtureReconciliation(fixed, [first, second])
      ).toMatchObject({
        scopeVerification: 'CALLER_ASSERTED',
        reportVerification: 'CALLER_ASSERTED',
        consistency: 'PER_ACCOUNT_OBSERVATION',
        totalTasks: 3,
        reportedTasks: 2,
        counts: { CURRENT_COMPLETE: 1, MISSING: 1, FAILURE: 0 },
        notReported: [{ accountId: 'b', date: '2026-10-03' }],
      })
      expect(() =>
        summarizeFixedFixtureReconciliation(fixed, [first, first])
      ).toThrow('duplicate tasks')
      expect(() =>
        summarizeFixedFixtureReconciliation(fixed, [
          { ...first, scopeId: 'different' },
        ])
      ).toThrow('Invalid fixture reconciliation report')
      expect(() =>
        summarizeFixedFixtureReconciliation(fixed, [
          {
            ...first,
            observations: [
              { date: '2026-10-03', accountId: 'other', status: 'MISSING' },
            ],
          },
        ])
      ).toThrow('unexpected or duplicate tasks')
    })

    it('reports read failures without confusing retries or empty scopes with coverage', async () => {
      const fixed = scope()
      mocks.readLatest.mockRejectedValueOnce(new Error('Fixture read failed'))
      const failed = await reconcileFixedFixtureValuationBatch({
        scope: fixed,
        limit: 1,
      })
      expect(
        summarizeFixedFixtureReconciliation(fixed, [failed])
      ).toMatchObject({
        totalTasks: 3,
        reportedTasks: 1,
        counts: { FAILURE: 1, CURRENT_COMPLETE: 0 },
        notReported: [
          { accountId: 'a', date: '2026-10-03' },
          { accountId: 'b', date: '2026-10-03' },
        ],
      })
      expect(
        summarizeFixedFixtureReconciliation({ ...fixed, accounts: [] }, [])
      ).toMatchObject({ totalTasks: 0, reportedTasks: 0, notReported: [] })
    })
  })

  it('refuses an unavailable observation without skipping its fixed task', async () => {
    const fixed = scope()
    const read = vi.fn().mockRejectedValueOnce(new Error('Fixture unavailable'))
    const failed = await runFixedFixtureValuationBatch(
      { scope: fixed, limit: 1 },
      read
    )
    expect(failed).toMatchObject({
      attempted: 1,
      failures: [{ accountId: 'a', error: 'Fixture unavailable' }],
      continuation: null,
      retry: { cursor: { offset: 0 }, limit: 1 },
    })
    expect(mocks.ensure).not.toHaveBeenCalled()
  })
})
