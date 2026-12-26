import { AccountingDecimal, isAccountingAmount } from './accounting-values.js'

type FundingEvent = {
  type: 'DEPOSIT' | 'WITHDRAWAL'
  accountId: string
  principalAud: string | null
}

type TransferEvent = {
  type: 'TRANSFER'
  sourceAccountId: string
  destinationAccountId: string
  principalAud: string | null
}

type InternalEvent = {
  type: 'TRADE' | 'INCOME' | 'FEE' | 'FX_CONVERSION' | 'REINVESTMENT'
  accountId: string
}

type FixtureEvent = FundingEvent | TransferEvent | InternalEvent

type Classification =
  | { status: 'EXTERNAL'; externalFlowAud: string }
  | { status: 'INTERNAL' | 'OUTSIDE_SCOPE' }
  | { status: 'UNAVAILABLE'; reason: 'MISSING_PRINCIPAL_AUD' }

function accountId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value
}

function principal(value: string | null) {
  if (value === null) return null
  if (!isAccountingAmount(value) || new AccountingDecimal(value).lte(0))
    throw new Error(
      'Fixture flow principal must be a positive accounting amount'
    )
  return new AccountingDecimal(value)
}

/** Classifies one caller-asserted fixture event, not an effective ledger history. */
export function classifyFixtureFlow(input: {
  selectedAccountIds: string[]
  event: FixtureEvent
}) {
  if (
    !Array.isArray(input.selectedAccountIds) ||
    input.selectedAccountIds.length === 0 ||
    !input.selectedAccountIds.every(accountId) ||
    new Set(input.selectedAccountIds).size !== input.selectedAccountIds.length
  )
    throw new Error('Fixture flow requires a nonempty, unique account scope')

  const selected = new Set(input.selectedAccountIds)
  const event = input.event
  let classification: Classification
  switch (event.type) {
    case 'DEPOSIT':
    case 'WITHDRAWAL': {
      if (!accountId(event.accountId))
        throw new Error('Fixture flow has an invalid account')
      const amount = principal(event.principalAud)
      if (!selected.has(event.accountId)) {
        classification = { status: 'OUTSIDE_SCOPE' }
      } else if (amount === null) {
        classification = {
          status: 'UNAVAILABLE',
          reason: 'MISSING_PRINCIPAL_AUD',
        }
      } else {
        classification = {
          status: 'EXTERNAL',
          externalFlowAud:
            event.type === 'DEPOSIT'
              ? amount.toFixed()
              : amount.negated().toFixed(),
        }
      }
      break
    }
    case 'TRANSFER': {
      if (
        !accountId(event.sourceAccountId) ||
        !accountId(event.destinationAccountId) ||
        event.sourceAccountId === event.destinationAccountId
      )
        throw new Error('Fixture transfer requires distinct accounts')
      const amount = principal(event.principalAud)
      const sourceSelected = selected.has(event.sourceAccountId)
      const destinationSelected = selected.has(event.destinationAccountId)
      if (sourceSelected && destinationSelected) {
        classification = { status: 'INTERNAL' }
      } else if (!sourceSelected && !destinationSelected) {
        classification = { status: 'OUTSIDE_SCOPE' }
      } else if (amount === null) {
        classification = {
          status: 'UNAVAILABLE',
          reason: 'MISSING_PRINCIPAL_AUD',
        }
      } else {
        classification = {
          status: 'EXTERNAL',
          externalFlowAud: sourceSelected
            ? amount.negated().toFixed()
            : amount.toFixed(),
        }
      }
      break
    }
    case 'TRADE':
    case 'INCOME':
    case 'FEE':
    case 'FX_CONVERSION':
    case 'REINVESTMENT':
      if (!accountId(event.accountId))
        throw new Error('Fixture flow has an invalid account')
      classification = {
        status: selected.has(event.accountId) ? 'INTERNAL' : 'OUTSIDE_SCOPE',
      }
      break
    default:
      throw new Error('Unsupported fixture flow event')
  }
  return {
    methodology: 'fixture-scope-flow-v1' as const,
    inputVerification: 'CALLER_ASSERTED' as const,
    reportingCurrency: 'AUD' as const,
    ...classification,
  }
}
