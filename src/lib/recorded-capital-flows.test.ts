import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CashCommand } from './cash-ledger.js'

const mocks = vi.hoisted(() => ({
  lock: vi.fn(),
  state: vi.fn(),
  review: vi.fn(),
  replay: vi.fn(),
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
vi.mock('./account-lock.js', () => ({ lockOwnedTradingAccount: mocks.lock }))
vi.mock('./draft-cash-ledger.js', () => ({
  readLiveCashState: mocks.state,
  reviewLiveCashSource: mocks.review,
}))
vi.mock('./cash-ledger.js', () => ({ replayCashLedger: mocks.replay }))

import { readRecordedCapitalFlows } from './recorded-capital-flows.js'

const base = {
  idempotencyKey: 'capital',
  source: { origin: 'MANUAL' as const, reference: 'statement' },
  effectiveDate: '2026-10-03',
  sequence: 1,
}
const deposit: CashCommand = {
  ...base,
  accountId: 'a',
  kind: 'DEPOSIT',
  cash: { currency: 'AUD', amount: '100' },
}
const withdrawal: CashCommand = {
  ...base,
  idempotencyKey: 'withdrawal',
  accountId: 'b',
  kind: 'WITHDRAWAL',
  cash: { currency: 'USD', amount: '20' },
}
const outgoing: CashCommand = {
  ...base,
  idempotencyKey: 'transfer',
  accountId: 'a',
  kind: 'TRANSFER_OUT',
  cash: { currency: 'AUD', amount: '30' },
  fee: '2',
  transfer: { fromAccountId: 'a', toAccountId: 'b' },
}
const incoming: CashCommand = {
  ...outgoing,
  accountId: 'b',
  kind: 'TRANSFER_IN',
  fee: '0',
}
function state(commands: CashCommand[] = []) {
  return {
    account: { status: 'ACTIVE' },
    openingDate: '2026-10-01',
    sourceObservationDate: '2026-11-20',
    opening: { openingDate: '2026-10-01', cashBalances: [] },
    history: { effective: new Map() },
    liveCommands: commands,
    ledger: { openingStatementId: 'opening' },
    acceptedFingerprint: 'a'.repeat(64),
    auditEventCount: 2,
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-23T01:00:00Z'))
  vi.resetAllMocks()
  mocks.lock.mockImplementation(async () => {
    expect(mocks.inTransaction).toBe(true)
  })
  mocks.state.mockImplementation(async (_db, _user, accountId: string) =>
    accountId === 'a'
      ? state([deposit, outgoing])
      : state([withdrawal, incoming])
  )
  mocks.review.mockResolvedValue({ cashCompleteness: 'COMPLETE' })
  mocks.replay.mockReturnValue({ funded: true })
})

afterEach(() => vi.useRealTimers())

describe('recorded selected-account capital flows', () => {
  it('cancels paired selected transfers and keeps native currencies separate', async () => {
    const result = await readRecordedCapitalFlows(
      'u',
      ['b', 'a'],
      '2026-10-01',
      '2026-10-04'
    )
    expect(mocks.lock.mock.calls.map((call) => call[2])).toEqual(['a', 'b'])
    expect(result).toMatchObject({
      sourceVerification: 'RECORDED_LEDGER_ONLY',
      boundary: 'END_OF_DAY',
      accounts: [{ accountId: 'a' }, { accountId: 'b' }],
      events: [
        { accountId: 'a', kind: 'DEPOSIT', currency: 'AUD', amount: '100' },
        { accountId: 'b', kind: 'WITHDRAWAL', currency: 'USD', amount: '-20' },
      ],
      totals: [
        { currency: 'AUD', amount: '100' },
        { currency: 'USD', amount: '-20' },
      ],
    })
  })

  it('treats transfer principal as external only for the selected side and excludes fees', async () => {
    expect(
      await readRecordedCapitalFlows('u', ['a'], '2026-10-01', '2026-10-04')
    ).toMatchObject({
      events: [
        { kind: 'DEPOSIT', amount: '100' },
        { kind: 'TRANSFER_OUT', amount: '-30' },
      ],
      totals: [{ currency: 'AUD', amount: '70' }],
    })
    expect(
      await readRecordedCapitalFlows('u', ['b'], '2026-10-01', '2026-10-04')
    ).toMatchObject({
      events: [
        { kind: 'TRANSFER_IN', amount: '30' },
        { kind: 'WITHDRAWAL', amount: '-20' },
      ],
    })
  })

  it('uses the open/closed day boundaries and ignores non-capital cash events', async () => {
    mocks.state.mockResolvedValue(
      state([
        { ...deposit, effectiveDate: '2026-10-02' },
        { ...deposit, effectiveDate: '2026-10-04', idempotencyKey: 'end' },
        { ...deposit, effectiveDate: '2026-10-05', idempotencyKey: 'later' },
        {
          ...base,
          accountId: 'a',
          kind: 'FX_CONVERSION',
          from: { currency: 'AUD', amount: '5' },
          to: { currency: 'USD', amount: '3' },
          fees: [],
        },
      ])
    )
    expect(
      await readRecordedCapitalFlows('u', ['a'], '2026-10-02', '2026-10-04')
    ).toMatchObject({
      events: [{ idempotencyKey: 'end', amount: '100' }],
      totals: [{ currency: 'AUD', amount: '100' }],
    })
  })

  it('uses only effective staged revisions and keeps the caller scope unchanged', async () => {
    const accounts = ['a']
    mocks.state.mockResolvedValue({
      ...state(),
      history: {
        effective: new Map([
          ['reversed', null],
          [
            'corrected',
            { ...deposit, cash: { currency: 'AUD', amount: '7.000000000001' } },
          ],
        ]),
      },
    })
    expect(
      await readRecordedCapitalFlows('u', accounts, '2026-10-01', '2026-10-04')
    ).toMatchObject({
      events: [{ amount: '7.000000000001' }],
      totals: [{ currency: 'AUD', amount: '7.000000000001' }],
    })
    expect(accounts).toEqual(['a'])
  })

  it('rejects invalid scope, dates and excessive history', async () => {
    for (const ids of [[], ['a', 'a'], [' a'], Array(21).fill('a')]) {
      await expect(
        readRecordedCapitalFlows('u', ids, '2026-10-01', '2026-10-04')
      ).rejects.toMatchObject({ status: 400 })
    }
    for (const [from, to] of [
      ['2026-10-04', '2026-10-04'],
      ['2026-10-01', '2026-11-23'],
      ['invalid', '2026-10-04'],
    ]) {
      await expect(
        readRecordedCapitalFlows('u', ['a'], from, to)
      ).rejects.toMatchObject({ status: 400 })
    }
    mocks.state.mockResolvedValue(state(Array(50001).fill(deposit)))
    await expect(
      readRecordedCapitalFlows('u', ['a'], '2026-10-01', '2026-10-04')
    ).rejects.toMatchObject({ status: 422 })
  })

  it('fails closed on ineligible, stale, unfunded, or out-of-period histories', async () => {
    for (const changes of [
      { account: { status: 'CLOSED' } },
      { openingDate: '2026-10-02' },
      { sourceObservationDate: '2026-10-03' },
    ]) {
      mocks.state.mockResolvedValueOnce({ ...state(), ...changes })
      await expect(
        readRecordedCapitalFlows('u', ['a'], '2026-10-01', '2026-10-04')
      ).rejects.toMatchObject({ status: 409 })
    }
    mocks.review.mockResolvedValueOnce({ cashCompleteness: 'INCOMPLETE' })
    await expect(
      readRecordedCapitalFlows('u', ['a'], '2026-10-01', '2026-10-04')
    ).rejects.toMatchObject({ status: 409 })
    mocks.replay.mockReturnValueOnce({ funded: false })
    await expect(
      readRecordedCapitalFlows('u', ['a'], '2026-10-01', '2026-10-04')
    ).rejects.toMatchObject({ status: 409 })
  })

  it('rejects unmatched and inconsistent selected transfer pairs', async () => {
    for (const other of [
      [],
      [{ ...incoming, cash: { currency: 'AUD', amount: '31' } }],
      [{ ...incoming, effectiveDate: '2026-10-04' }],
    ]) {
      mocks.state.mockImplementationOnce(async () => state([outgoing]))
      mocks.state.mockImplementationOnce(async () => state(other))
      await expect(
        readRecordedCapitalFlows('u', ['a', 'b'], '2026-10-01', '2026-10-04')
      ).rejects.toThrow(/matching effective transfer sides/)
    }
    mocks.state.mockResolvedValueOnce({
      ...state(),
      history: { effective: new Map([['transfer', outgoing]]) },
    })
    await expect(
      readRecordedCapitalFlows('u', ['a'], '2026-10-01', '2026-10-04')
    ).rejects.toThrow(/Staged transfers/)
    mocks.state.mockResolvedValueOnce(
      state([{ ...deposit, accountId: 'other' }])
    )
    await expect(
      readRecordedCapitalFlows('u', ['a'], '2026-10-01', '2026-10-04')
    ).rejects.toThrow(/different account/)
  })
})
