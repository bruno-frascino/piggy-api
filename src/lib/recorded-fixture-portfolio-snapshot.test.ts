import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  period: vi.fn(),
  valuation: vi.fn(),
  inTransaction: false,
}))

vi.mock('./prisma.js', () => ({
  prisma: {
    $transaction: async (callback: (db: unknown) => unknown) => {
      mocks.inTransaction = true
      try {
        return await callback({})
      } finally {
        mocks.inTransaction = false
      }
    },
  },
}))
vi.mock('./recorded-portfolio-period.js', () => ({
  readRecordedPortfolioPeriodLocked: mocks.period,
}))
vi.mock('./recorded-fixture-valuation-aggregate.js', () => ({
  readRecordedFixtureValuationAggregateLocked: mocks.valuation,
}))

import { readRecordedFixturePortfolioSnapshot } from './recorded-fixture-portfolio-snapshot.js'

const heads = [
  {
    accountId: 'a',
    openingStatementId: 'opening-a',
    sourceFingerprint: 'source-a',
    auditNumber: 1,
  },
  {
    accountId: 'b',
    openingStatementId: 'opening-b',
    sourceFingerprint: 'source-b',
    auditNumber: 2,
  },
]
const period = { flows: { accounts: heads, events: [] } }

beforeEach(() => {
  vi.resetAllMocks()
  mocks.period.mockImplementation(async () => {
    expect(mocks.inTransaction).toBe(true)
    return period
  })
  mocks.valuation.mockImplementation(async (_db, _user, _scope, date) => {
    expect(mocks.inTransaction).toBe(true)
    return {
      accounts: heads,
      date,
      status: 'AVAILABLE',
      totalValueAud: date === '2026-10-01' ? '100' : '150',
    }
  })
})

describe('recorded fixture portfolio snapshot', () => {
  const read = () =>
    readRecordedFixturePortfolioSnapshot(
      'user',
      ['b', 'a'],
      '2026-10-01',
      '2026-10-03'
    )

  it('reads both valuations and recorded flows within one transaction', async () => {
    expect(await read()).toMatchObject({
      inputVerification: 'CALLER_ASSERTED',
      valuationStatus: 'AVAILABLE',
      period,
      opening: { date: '2026-10-01', totalValueAud: '100' },
      closing: { date: '2026-10-03', totalValueAud: '150' },
    })
    expect(mocks.period).toHaveBeenCalledWith(
      expect.anything(),
      'user',
      ['b', 'a'],
      '2026-10-01',
      '2026-10-03'
    )
    expect(mocks.valuation.mock.calls.map((call) => call[3])).toEqual([
      '2026-10-01',
      '2026-10-03',
    ])
  })

  it.each([0, 1])(
    'marks the snapshot unavailable for missing boundary %i',
    async (index) => {
      mocks.valuation.mockImplementation(async (_db, _user, _scope, date) => ({
        accounts: heads,
        date,
        ...(date === ['2026-10-01', '2026-10-03'][index]
          ? { status: 'UNAVAILABLE', issues: [{ reason: 'MISSING_ACCOUNT' }] }
          : { status: 'AVAILABLE', totalValueAud: '100' }),
      }))
      const snapshot = await read()
      expect(snapshot.valuationStatus).toBe('UNAVAILABLE')
      expect(
        index === 0 ? snapshot.opening : snapshot.closing
      ).not.toHaveProperty('totalValueAud')
    }
  )

  it.each([
    { accountId: 'other' },
    { openingStatementId: 'other' },
    { sourceFingerprint: 'other' },
    { auditNumber: 3 },
  ])('rejects mismatched valuation heads: %j', async (changes) => {
    mocks.valuation.mockResolvedValueOnce({
      accounts: [{ ...heads[0], ...changes }, heads[1]],
      status: 'AVAILABLE',
      totalValueAud: '100',
    })
    await expect(read()).rejects.toMatchObject({ status: 409 })
  })

  it('rejects missing accounts and propagates reader errors', async () => {
    mocks.valuation.mockResolvedValueOnce({
      accounts: [heads[0]],
      status: 'UNAVAILABLE',
    })
    await expect(read()).rejects.toMatchObject({ status: 409 })
    mocks.period.mockRejectedValueOnce(new Error('Source incomplete'))
    await expect(read()).rejects.toThrow('Source incomplete')
    mocks.valuation.mockRejectedValueOnce(new Error('Valuation unavailable'))
    await expect(read()).rejects.toThrow('Valuation unavailable')
  })
})
