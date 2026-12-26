import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  flows: vi.fn(),
  inventory: vi.fn(),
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
vi.mock('./recorded-capital-flows.js', () => ({
  readRecordedCapitalFlowsLocked: mocks.flows,
}))
vi.mock('./historical-account-inventory.js', () => ({
  readHistoricalAccountInventoryLocked: mocks.inventory,
}))

import { readRecordedPortfolioPeriod } from './recorded-portfolio-period.js'

const account = {
  accountId: 'a',
  openingStatementId: 'opening',
  sourceFingerprint: 'a'.repeat(64),
  auditNumber: 2,
}
const flows = {
  methodology: 'recorded-capital-flows-v1',
  sourceVerification: 'RECORDED_LEDGER_ONLY',
  accounts: [account],
  events: [{ amount: '50', currency: 'AUD' }],
}

function inventory(date: string) {
  return {
    ...account,
    date,
    boundary: 'END_OF_DAY',
    timezone: 'Australia/Sydney',
    cash: [{ currency: 'AUD', amount: date === '2026-10-01' ? '100' : '150' }],
    holdings: [],
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.flows.mockImplementation(async () => {
    expect(mocks.inTransaction).toBe(true)
    return flows
  })
  mocks.inventory.mockImplementation(async (_db, _user, _account, date) => {
    expect(mocks.inTransaction).toBe(true)
    return { inventory: inventory(date) }
  })
})

describe('recorded portfolio period', () => {
  it('combines both inventory boundaries and flows in the same transaction', async () => {
    const result = await readRecordedPortfolioPeriod(
      'u',
      ['a'],
      '2026-10-01',
      '2026-10-03'
    )
    expect(result).toEqual({
      methodology: 'recorded-portfolio-period-v1',
      sourceVerification: 'RECORDED_LEDGER_ONLY',
      boundary: 'END_OF_DAY',
      timezone: 'Australia/Sydney',
      fromDate: '2026-10-01',
      toDate: '2026-10-03',
      accounts: [
        {
          accountId: 'a',
          opening: inventory('2026-10-01'),
          closing: inventory('2026-10-03'),
        },
      ],
      flows,
    })
    expect(mocks.flows).toHaveBeenCalledWith(
      expect.anything(),
      'u',
      ['a'],
      '2026-10-01',
      '2026-10-03'
    )
    expect(mocks.inventory).toHaveBeenCalledTimes(2)
  })

  it.each([
    { accountId: 'other' },
    { openingStatementId: 'other' },
    { sourceFingerprint: 'b'.repeat(64) },
    { auditNumber: 3 },
    { date: '2026-10-02' },
  ])('rejects inconsistent inventory identity: %j', async (changes) => {
    mocks.inventory.mockResolvedValueOnce({
      inventory: { ...inventory('2026-10-01'), ...changes },
    })
    await expect(
      readRecordedPortfolioPeriod('u', ['a'], '2026-10-01', '2026-10-03')
    ).rejects.toMatchObject({ status: 409 })
  })

  it('propagates unavailable flow and inventory histories without a partial snapshot', async () => {
    mocks.flows.mockRejectedValueOnce(new Error('Source incomplete'))
    await expect(
      readRecordedPortfolioPeriod('u', ['a'], '2026-10-01', '2026-10-03')
    ).rejects.toThrow('Source incomplete')
    expect(mocks.inventory).not.toHaveBeenCalled()
    mocks.inventory.mockRejectedValueOnce(new Error('Inventory unavailable'))
    await expect(
      readRecordedPortfolioPeriod('u', ['a'], '2026-10-01', '2026-10-03')
    ).rejects.toThrow('Inventory unavailable')
  })
})
