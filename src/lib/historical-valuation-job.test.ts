import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runHistoricalValuationJob } from './historical-valuation-job.js'

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  queryRaw: vi.fn(),
  ensure: vi.fn(),
}))

vi.mock('./prisma.js', () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
    tradingAccount: { findMany: mocks.findMany },
  },
}))
vi.mock('./historical-valuation-revisions.js', () => ({
  ensureHistoricalValuationRevision: mocks.ensure,
}))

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
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('runHistoricalValuationJob', () => {
  it('refuses production, non-fixture and overridden database targets before querying', async () => {
    const options = { from: '2026-10-02', to: '2026-10-02' }
    const readFixture = vi.fn().mockResolvedValue({ prices: [], fx: [] })
    for (const [nodeEnv, url] of [
      ['production', 'postgresql://localhost/valuation_test'],
      ['development', 'postgresql://localhost/valuation_test'],
      ['test', 'postgresql://localhost/piggy_db'],
      ['test', 'postgresql://example.invalid/valuation_test'],
      ['test', 'postgresql://localhost/valuation_test?host=example.invalid'],
      ['test', 'postgresql://localhost/valuation_test?database=piggy_db'],
      ['test', 'not-a-url'],
      ['test', ''],
    ] as const) {
      vi.stubEnv('NODE_ENV', nodeEnv)
      vi.stubEnv('DATABASE_URL', url)
      await expect(
        runHistoricalValuationJob(options, readFixture)
      ).rejects.toThrow('require a local test database')
    }
    expect(mocks.queryRaw).not.toHaveBeenCalled()
    expect(mocks.findMany).not.toHaveBeenCalled()
    expect(readFixture).not.toHaveBeenCalled()
  })

  it('rejects a connected database that does not match the fixture target', async () => {
    mocks.queryRaw.mockResolvedValue([{ name: 'piggy_db' }])
    await expect(
      runHistoricalValuationJob({ from: '2026-10-02', to: '2026-10-02' })
    ).rejects.toThrow('database does not match the test target')
    expect(mocks.findMany).not.toHaveBeenCalled()
    expect(mocks.ensure).not.toHaveBeenCalled()
  })

  it('rejects invalid, unfinished or unbounded work before querying', async () => {
    for (const options of [
      { from: 'invalid', to: '2026-10-02' },
      { from: '2026-10-03', to: '2026-10-02' },
      { from: '2026-10-10', to: '2026-10-10' },
      { from: '2026-08-01', to: '2026-09-01' },
      { from: '2026-10-02', to: '2026-10-02', limit: 0 },
      { from: '2026-10-02', to: '2026-10-02', limit: 1001 },
      { from: '2026-10-02', to: '2026-10-02', afterAccountId: ' ' },
    ]) {
      await expect(runHistoricalValuationJob(options)).rejects.toThrow(
        'Invalid historical valuation job'
      )
    }
    expect(mocks.findMany).not.toHaveBeenCalled()
  })

  it('bounds work and returns a resumable cursor without hiding incomplete data', async () => {
    mocks.findMany.mockResolvedValueOnce([
      { id: 'a', userId: 'owner-a' },
      { id: 'b', userId: 'owner-b' },
    ])
    mocks.ensure.mockResolvedValueOnce({
      reused: false,
      revision: { result: { completeness: 'INCOMPLETE' } },
    })
    const result = await runHistoricalValuationJob({
      from: '2026-10-02',
      to: '2026-10-03',
      limit: 1,
    })
    expect(result).toEqual({
      attempted: 1,
      created: 1,
      reused: 0,
      incomplete: 1,
      failures: [],
      continuation: { date: '2026-10-02', afterAccountId: 'a' },
      retry: null,
    })
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'ACTIVE',
          isDemo: false,
          user: { deletedAt: null },
          cashLedger: expect.any(Object),
        }),
        take: 2,
      })
    )
    expect(mocks.ensure).toHaveBeenCalledWith(
      'owner-a',
      'a',
      '2026-10-02',
      { prices: [], fx: [] },
      { preserveSuppliedInputs: true }
    )
  })

  it('resumes across dates and reports reused revisions', async () => {
    mocks.findMany
      .mockResolvedValueOnce([{ id: 'b', userId: 'owner-b' }])
      .mockResolvedValueOnce([{ id: 'a', userId: 'owner-a' }])
    mocks.ensure
      .mockResolvedValueOnce({
        reused: true,
        revision: { result: { completeness: 'INCOMPLETE' } },
      })
      .mockResolvedValueOnce({
        reused: false,
        revision: { result: { completeness: 'COMPLETE' } },
      })
    expect(
      await runHistoricalValuationJob({
        from: '2026-10-02',
        to: '2026-10-03',
        afterAccountId: 'a',
        limit: 2,
      })
    ).toEqual({
      attempted: 2,
      created: 1,
      reused: 1,
      incomplete: 1,
      failures: [],
      continuation: null,
      retry: null,
    })
    expect(mocks.findMany.mock.calls[0][0].where.id).toEqual({ gt: 'a' })
    expect(mocks.findMany.mock.calls[1][0].where.id).toBeUndefined()
    expect(mocks.ensure.mock.calls.map((call) => call[2])).toEqual([
      '2026-10-02',
      '2026-10-03',
    ])
  })

  it('passes account-specific fixture observations to the revision writer', async () => {
    mocks.findMany.mockResolvedValue([
      { id: 'a', userId: 'owner-a' },
      { id: 'b', userId: 'owner-b' },
    ])
    mocks.ensure.mockResolvedValue({
      reused: false,
      revision: { result: { completeness: 'INCOMPLETE' } },
    })
    const observations = {
      prices: [],
      fx: [
        {
          currency: 'USD',
          source: 'RBA' as const,
          sourceUrl: 'https://example.invalid/fixture',
          observationDate: '2026-10-02',
          retrievedAt: '2026-10-03T00:00:00Z',
          foreignUnitsPerAud: '0.5',
          rateToAud: '2',
          calendarVersion: 'fixture',
        },
      ],
    }
    const readFixture = vi.fn(
      ({ accountId }: { accountId: string; date: string }) =>
        accountId === 'a' ? observations : { prices: [], fx: [] }
    )
    await runHistoricalValuationJob(
      { from: '2026-10-02', to: '2026-10-02' },
      readFixture
    )
    expect(readFixture).toHaveBeenCalledWith({
      accountId: 'a',
      date: '2026-10-02',
    })
    expect(readFixture).toHaveBeenCalledWith({
      accountId: 'b',
      date: '2026-10-02',
    })
    expect(mocks.ensure).toHaveBeenCalledWith(
      'owner-a',
      'a',
      '2026-10-02',
      observations,
      { preserveSuppliedInputs: true }
    )
    expect(mocks.ensure).toHaveBeenCalledWith(
      'owner-b',
      'b',
      '2026-10-02',
      { prices: [], fx: [] },
      { preserveSuppliedInputs: true }
    )
  })

  it('reports fixture loading failures and retries without writing that account', async () => {
    mocks.findMany.mockResolvedValue([{ id: 'a', userId: 'owner-a' }])
    mocks.ensure.mockResolvedValue({
      reused: false,
      revision: { result: { completeness: 'INCOMPLETE' } },
    })
    const readFixture = vi
      .fn()
      .mockRejectedValueOnce(new Error('Fixture unavailable'))
      .mockResolvedValue({ prices: [], fx: [] })
    const options = { from: '2026-10-02', to: '2026-10-02' }
    expect(
      (await runHistoricalValuationJob(options, readFixture)).failures
    ).toEqual([
      { date: '2026-10-02', accountId: 'a', error: 'Fixture unavailable' },
    ])
    expect(mocks.ensure).not.toHaveBeenCalled()
    expect(await runHistoricalValuationJob(options, readFixture)).toMatchObject(
      {
        created: 1,
        failures: [],
      }
    )
    expect(mocks.ensure).toHaveBeenCalledTimes(1)
  })

  it('reports individual failures and allows the same batch to be retried', async () => {
    const accounts = [
      { id: 'a', userId: 'owner-a' },
      { id: 'b', userId: 'owner-b' },
    ]
    mocks.findMany.mockResolvedValue(accounts)
    mocks.ensure
      .mockRejectedValueOnce(new Error('Source is incomplete'))
      .mockResolvedValue({
        reused: true,
        revision: { result: { completeness: 'COMPLETE' } },
      })
    const options = { from: '2026-10-02', to: '2026-10-02' }
    const first = await runHistoricalValuationJob(options)
    expect(first.failures).toEqual([
      { date: '2026-10-02', accountId: 'a', error: 'Source is incomplete' },
    ])
    expect(first.reused).toBe(1)
    const retried = await runHistoricalValuationJob(options)
    expect(retried.failures).toEqual([])
    expect(retried.reused).toBe(2)
  })

  it('withholds pagination after a failure and supplies the original bounded retry', async () => {
    mocks.findMany.mockResolvedValue([
      { id: 'b', userId: 'owner-b' },
      { id: 'c', userId: 'owner-c' },
      { id: 'd', userId: 'owner-d' },
    ])
    mocks.ensure
      .mockRejectedValueOnce(new Error('Source unavailable'))
      .mockResolvedValue({
        reused: true,
        revision: { result: { completeness: 'INCOMPLETE' } },
      })
    const options = {
      from: '2026-10-02',
      to: '2026-10-03',
      afterAccountId: 'a',
      limit: 2,
    }
    const failed = await runHistoricalValuationJob(options)
    expect(failed).toMatchObject({
      attempted: 2,
      reused: 1,
      failures: [{ date: '2026-10-02', accountId: 'b' }],
      continuation: null,
      retry: options,
    })
    const retried = await runHistoricalValuationJob(options)
    expect(retried).toMatchObject({
      attempted: 2,
      reused: 2,
      failures: [],
      continuation: { date: '2026-10-02', afterAccountId: 'c' },
      retry: null,
    })
  })

  it('retries the original range when a later date fails', async () => {
    mocks.findMany
      .mockResolvedValueOnce([{ id: 'a', userId: 'owner-a' }])
      .mockResolvedValueOnce([{ id: 'b', userId: 'owner-b' }])
    mocks.ensure
      .mockResolvedValueOnce({
        reused: true,
        revision: { result: { completeness: 'COMPLETE' } },
      })
      .mockRejectedValueOnce(new Error('Source unavailable'))
    expect(
      await runHistoricalValuationJob({
        from: '2026-10-02',
        to: '2026-10-03',
        limit: 2,
      })
    ).toMatchObject({
      continuation: null,
      retry: { from: '2026-10-02', to: '2026-10-03', limit: 2 },
    })
  })

  it('reports an invalid retained completeness rather than success', async () => {
    mocks.findMany.mockResolvedValue([{ id: 'a', userId: 'owner-a' }])
    mocks.ensure.mockResolvedValue({
      reused: true,
      revision: { result: {} },
    })
    const result = await runHistoricalValuationJob({
      from: '2026-10-02',
      to: '2026-10-02',
    })
    expect(result.failures).toEqual([
      {
        date: '2026-10-02',
        accountId: 'a',
        error: 'Stored valuation has invalid completeness',
      },
    ])
    expect(result.reused).toBe(0)
  })
})
