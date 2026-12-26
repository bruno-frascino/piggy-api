import { lockOwnedTradingAccount } from './account-lock.js'
import { sydneyCalendarDate } from './accounting-preview.js'
import { AccountingDecimal, isAccountingDate } from './accounting-values.js'
import { replayCashLedger, type CashCommand } from './cash-ledger.js'
import { readLiveCashState, reviewLiveCashSource } from './draft-cash-ledger.js'
import { prisma } from './prisma.js'

const MAX_ACCOUNTS = 20
const MAX_COMMANDS = 50000

type Transfer = Extract<CashCommand, { kind: 'TRANSFER_IN' | 'TRANSFER_OUT' }>

function fail(message: string, status = 409): never {
  throw Object.assign(new Error(message), {
    name: status === 400 ? 'Validation Error' : 'Accounting Conflict',
    status,
  })
}

function validId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 200 &&
    value.trim() === value &&
    !Array.from(value).some(
      (character) =>
        character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127
    )
  )
}

/** Internal end-of-day flows only; account audit heads must be revalidated after unlock. */
export async function readRecordedCapitalFlows(
  userId: string,
  selectedAccountIds: string[],
  fromDate: string,
  toDate: string
) {
  const now = new Date()
  if (
    !Array.isArray(selectedAccountIds) ||
    selectedAccountIds.length === 0 ||
    selectedAccountIds.length > MAX_ACCOUNTS ||
    !selectedAccountIds.every(validId) ||
    new Set(selectedAccountIds).size !== selectedAccountIds.length ||
    !isAccountingDate(fromDate) ||
    !isAccountingDate(toDate) ||
    fromDate >= toDate ||
    toDate >= sydneyCalendarDate(now)
  )
    fail(
      'Recorded capital flows require a valid completed period and unique account scope',
      400
    )

  const accountIds = [...selectedAccountIds].sort()
  return prisma.$transaction(
    async (db) => {
      for (const accountId of accountIds)
        await lockOwnedTradingAccount(db, userId, accountId)
      const selected = new Set(accountIds)
      const commands: CashCommand[] = []
      const accounts: {
        accountId: string
        openingStatementId: string
        sourceFingerprint: string
        auditNumber: number
      }[] = []
      for (const accountId of accountIds) {
        const state = await readLiveCashState(
          db,
          userId,
          accountId,
          now,
          undefined,
          true
        )
        if (
          state.account.status !== 'ACTIVE' ||
          fromDate < state.openingDate ||
          toDate > state.sourceObservationDate
        )
          fail(
            'Account is ineligible or the period is outside its reviewed history'
          )
        const review = await reviewLiveCashSource(db, userId, accountId, state)
        if (review.cashCompleteness !== 'COMPLETE')
          fail('Each selected account requires a complete current cash history')
        const staged = [...state.history.effective.values()].filter(
          (command): command is CashCommand => command !== null
        )
        if (
          staged.some(
            (command) =>
              command.kind === 'TRANSFER_IN' || command.kind === 'TRANSFER_OUT'
          )
        )
          fail('Staged transfers cannot establish a paired live transfer')
        const effective = [...staged, ...state.liveCommands]
        if (commands.length + effective.length > MAX_COMMANDS)
          fail('Selected account history exceeds the supported flow limit', 422)
        if (effective.some((command) => command.accountId !== accountId))
          fail('Effective cash command belongs to a different account')
        if (!replayCashLedger(accountId, state.opening, effective, now).funded)
          fail('Each selected account requires a funded effective cash history')
        commands.push(...effective)
        accounts.push({
          accountId,
          openingStatementId: state.ledger.openingStatementId,
          sourceFingerprint: state.acceptedFingerprint,
          auditNumber: state.auditEventCount,
        })
      }

      const pairs = new Map<string, Transfer[]>()
      for (const command of commands) {
        if (
          (command.kind !== 'TRANSFER_IN' && command.kind !== 'TRANSFER_OUT') ||
          !selected.has(command.transfer.fromAccountId) ||
          !selected.has(command.transfer.toAccountId)
        )
          continue
        const key = JSON.stringify([
          command.transfer.fromAccountId,
          command.transfer.toAccountId,
          command.idempotencyKey,
        ])
        const pair = pairs.get(key) ?? []
        pair.push(command)
        pairs.set(key, pair)
      }
      for (const pair of pairs.values()) {
        const outgoing = pair.find((command) => command.kind === 'TRANSFER_OUT')
        const incoming = pair.find((command) => command.kind === 'TRANSFER_IN')
        if (
          pair.length !== 2 ||
          !outgoing ||
          !incoming ||
          outgoing.accountId !== outgoing.transfer.fromAccountId ||
          incoming.accountId !== outgoing.transfer.toAccountId ||
          outgoing.effectiveDate !== incoming.effectiveDate ||
          outgoing.cash.currency !== incoming.cash.currency ||
          outgoing.cash.amount !== incoming.cash.amount ||
          incoming.fee !== '0'
        )
          fail(
            'Selected accounts do not contain matching effective transfer sides'
          )
      }

      const events = commands.flatMap((command) => {
        if (command.effectiveDate <= fromDate || command.effectiveDate > toDate)
          return []
        switch (command.kind) {
          case 'BUY':
          case 'SELL':
          case 'FX_CONVERSION':
          case 'INCOME':
            return []
          case 'TRANSFER_IN':
          case 'TRANSFER_OUT':
            if (
              selected.has(command.transfer.fromAccountId) &&
              selected.has(command.transfer.toAccountId)
            )
              return []
            break
          case 'DEPOSIT':
          case 'WITHDRAWAL':
            break
          default: {
            const unsupported: never = command
            throw new Error(
              `Unsupported recorded cash command: ${String(unsupported)}`
            )
          }
        }
        const amount = new AccountingDecimal(command.cash.amount)
        const signed =
          command.kind === 'WITHDRAWAL' || command.kind === 'TRANSFER_OUT'
            ? amount.negated()
            : amount
        return [
          {
            accountId: command.accountId,
            effectiveDate: command.effectiveDate,
            sequence: command.sequence,
            kind: command.kind,
            currency: command.cash.currency,
            amount: signed.toFixed(),
            idempotencyKey: command.idempotencyKey,
            source: command.source,
          },
        ]
      })
      events.sort(
        (a, b) =>
          a.effectiveDate.localeCompare(b.effectiveDate) ||
          a.accountId.localeCompare(b.accountId) ||
          a.sequence - b.sequence ||
          a.idempotencyKey.localeCompare(b.idempotencyKey)
      )
      const totals = new Map<string, InstanceType<typeof AccountingDecimal>>()
      for (const event of events)
        totals.set(
          event.currency,
          (totals.get(event.currency) ?? new AccountingDecimal(0)).plus(
            event.amount
          )
        )
      return {
        methodology: 'recorded-capital-flows-v1' as const,
        sourceVerification: 'RECORDED_LEDGER_ONLY' as const,
        boundary: 'END_OF_DAY' as const,
        timezone: 'Australia/Sydney' as const,
        fromDate,
        toDate,
        accounts,
        events,
        totals: [...totals]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([currency, amount]) => ({
            currency,
            amount: amount.toFixed(),
          })),
      }
    },
    { isolationLevel: 'ReadCommitted', timeout: 20000, maxWait: 5000 }
  )
}
