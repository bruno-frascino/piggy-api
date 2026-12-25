import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CashCommand } from './cash-ledger.js'

const mocks = vi.hoisted(() => ({
  lock: vi.fn(),
  state: vi.fn(),
  review: vi.fn(),
  positions: vi.fn(),
  trades: vi.fn(),
  splits: vi.fn(),
  inTransaction: false,
}))
vi.mock('./prisma.js', () => ({
  prisma: {
    $transaction: async (callback: (db: unknown) => unknown) => {
      mocks.inTransaction = true
      try {
        return await callback({
          position: { findMany: mocks.positions },
          transaction: { findMany: mocks.trades },
        })
      } finally {
        mocks.inTransaction = false
      }
    },
  },
}))
vi.mock('./account-lock.js', () => ({ lockOwnedTradingAccount: mocks.lock }))
vi.mock('./draft-cash-ledger.js', () => ({
  readLiveCashState: mocks.state,
  reviewLiveCashSource: mocks.review,
}))
vi.mock('./stored-parcel-inventory.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./stored-parcel-inventory.js')>()),
  readStoredSplitHistory: mocks.splits,
}))
import { readHistoricalAccountInventory } from './historical-account-inventory.js'
import { readHistoricalAccountValuation } from './historical-account-valuation.js'

const deposit: CashCommand = {
  accountId: 'a1',
  idempotencyKey: 'deposit',
  source: { origin: 'MANUAL', reference: 'deposit' },
  effectiveDate: '2026-10-02',
  sequence: 1,
  kind: 'DEPOSIT',
  cash: { currency: 'AUD', amount: '50' },
}
const sell: CashCommand = {
  accountId: 'a1',
  idempotencyKey: 'sell',
  source: { origin: 'MANUAL', reference: 'sale' },
  effectiveDate: '2026-10-03',
  sequence: 1,
  kind: 'SELL',
  consideration: { currency: 'AUD', amount: '120' },
  fees: [{ currency: 'AUD', amount: '1' }],
  transactionIds: ['sale'],
}
const position = {
  id: 'p1',
  accountId: 'a1',
  assetId: 'asset1',
  openDate: new Date('2026-09-30T00:00:00Z'),
  asset: {
    symbol: 'AAA',
    assetType: 'EQUITY',
    exchange: { code: 'ASX', currency: 'AUD' },
  },
}
const buy = {
  id: 'buy',
  positionId: 'p1',
  type: 'BUY',
  date: new Date('2026-09-30T00:00:00Z'),
  quantity: 2,
}
const sale = {
  id: 'sale',
  positionId: 'p1',
  type: 'SELL',
  date: new Date('2026-10-03T00:00:00Z'),
  quantity: 2,
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-23T01:00:00Z'))
  vi.resetAllMocks()
  mocks.lock.mockImplementation(async () => {
    expect(mocks.inTransaction).toBe(true)
  })
  afterEach(() => vi.useRealTimers())
  mocks.state.mockResolvedValue({
    account: { status: 'ACTIVE' },
    opening: {
      openingDate: '2026-10-01',
      cashBalances: [{ currency: 'AUD', amount: '100' }],
    },
    history: {
      effective: new Map([
        ['reversed', null],
        ['deposit', deposit],
      ]),
    },
    liveCommands: [sell],
    acceptedFingerprint: 'a'.repeat(64),
    ledger: { openingStatementId: 'opening' },
    auditEventCount: 3,
  })
  mocks.review.mockResolvedValue({ cashCompleteness: 'COMPLETE' })
  mocks.positions.mockResolvedValue([position])
  mocks.trades.mockResolvedValue([buy, sale])
  mocks.splits.mockResolvedValue({ actions: [], effectsByPosition: new Map() })
})

describe('historical account inventory', () => {
  it('replays opening, deposits and full disposals at their end-of-day boundaries', async () => {
    expect(
      await readHistoricalAccountInventory('u1', 'a1', '2026-10-01')
    ).toMatchObject({
      date: '2026-10-01',
      cash: [{ currency: 'AUD', amount: '100', netExternalContribution: '0' }],
      holdings: [{ symbol: 'AAA', quantity: '2', positionCount: 1 }],
      openingStatementId: 'opening',
      auditNumber: 3,
      boundary: 'END_OF_DAY',
    })
    expect(
      await readHistoricalAccountInventory('u1', 'a1', '2026-10-02')
    ).toMatchObject({
      cash: [{ amount: '150', netExternalContribution: '50' }],
      holdings: [{ quantity: '2' }],
    })
    expect(
      await readHistoricalAccountInventory('u1', 'a1', '2026-10-03')
    ).toMatchObject({
      cash: [{ amount: '269', netExternalContribution: '50' }],
      holdings: [],
    })
    expect(mocks.lock).toHaveBeenCalledWith(expect.anything(), 'u1', 'a1')
    expect(mocks.positions).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u1', accountId: 'a1', voidedAt: null },
      })
    )
  })

  it('aggregates effective parcels but never uses today’s position quantity', async () => {
    mocks.positions.mockResolvedValue([
      position,
      { ...position, id: 'p2', quantity: 900 },
    ])
    mocks.trades.mockResolvedValue([
      buy,
      sale,
      { ...buy, id: 'buy2', positionId: 'p2', quantity: 3 },
    ])
    expect(
      await readHistoricalAccountInventory('u1', 'a1', '2026-10-02')
    ).toMatchObject({
      holdings: [{ quantity: '5', positionCount: 2 }],
    })
  })

  it('values the locked historical replay through a deposit and full sale', async () => {
    const observations = {
      prices: [
        {
          assetId: 'asset1',
          symbol: 'AAA',
          assetType: 'EQUITY',
          exchangeCode: 'ASX',
          currency: 'AUD',
          price: '60',
          source: 'fixture',
          sourceUrl: 'https://example.test/price',
          observationDate: '2026-10-02',
          observedAt: '2026-10-02T05:00:00Z',
          retrievedAt: '2026-10-04T00:00:00Z',
          priceKind: 'SESSION_CLOSE' as const,
          priceBasis: 'UNADJUSTED' as const,
          freshness: 'CURRENT' as const,
        },
      ],
      fx: [],
    }
    expect(
      await readHistoricalAccountValuation(
        'u1',
        'a1',
        '2026-10-02',
        observations
      )
    ).toMatchObject({
      sourceFingerprint: 'a'.repeat(64),
      openingStatementId: 'opening',
      auditNumber: 3,
      totalHoldingsAud: '120',
      totalCashAud: '150',
      totalValueAud: '270',
      completeness: 'COMPLETE',
    })
    expect(
      await readHistoricalAccountValuation('u1', 'a1', '2026-10-03', {
        prices: [],
        fx: [],
      })
    ).toMatchObject({
      holdings: [],
      totalCashAud: '269',
      totalValueAud: '269',
      completeness: 'COMPLETE',
    })
    mocks.review.mockResolvedValueOnce({ cashCompleteness: 'INCOMPLETE' })
    await expect(
      readHistoricalAccountValuation('u1', 'a1', '2026-10-02', observations)
    ).rejects.toMatchObject({ status: 409 })
  })

  it('rejects invalid or incomplete inputs instead of producing partial inventory', async () => {
    await expect(
      readHistoricalAccountInventory('u1', 'a1', 'bad')
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      readHistoricalAccountInventory('u1', 'a1', '9999-12-31')
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      readHistoricalAccountInventory('u1', 'a1', '2026-09-30')
    ).rejects.toMatchObject({ status: 422 })
    mocks.review.mockResolvedValueOnce({ cashCompleteness: 'INCOMPLETE' })
    await expect(
      readHistoricalAccountInventory('u1', 'a1', '2026-10-02')
    ).rejects.toMatchObject({ status: 409 })
    mocks.trades.mockResolvedValueOnce([sale])
    await expect(
      readHistoricalAccountInventory('u1', 'a1', '2026-10-02')
    ).rejects.toThrow(/exactly one acquisition/)
  })

  it('rejects excess history and orphan active split effects', async () => {
    mocks.positions.mockResolvedValueOnce(Array(5001).fill(position))
    await expect(
      readHistoricalAccountInventory('u1', 'a1', '2026-10-02')
    ).rejects.toMatchObject({ status: 422 })
    mocks.splits.mockResolvedValueOnce({
      actions: [],
      effectsByPosition: new Map([['other', [{ action: { reversal: null } }]]]),
    })
    await expect(
      readHistoricalAccountInventory('u1', 'a1', '2026-10-02')
    ).rejects.toThrow(/Split effect/)
  })

  it('rejects a later unfunded effective timeline even when the requested day was funded', async () => {
    const state = await mocks.state()
    mocks.state.mockResolvedValue({
      ...state,
      liveCommands: [
        {
          ...deposit,
          idempotencyKey: 'withdrawal',
          source: { origin: 'MANUAL', reference: 'withdrawal' },
          kind: 'WITHDRAWAL',
          effectiveDate: '2026-10-05',
          cash: { currency: 'AUD', amount: '1000' },
        },
      ],
    })
    await expect(
      readHistoricalAccountInventory('u1', 'a1', '2026-10-02')
    ).rejects.toMatchObject({ status: 409, message: /not funded/ })
  })
})
