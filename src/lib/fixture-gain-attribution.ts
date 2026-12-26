import { AccountingDecimal, isAccountingAmount } from './accounting-values.js'

interface FixtureGainAttributionInput {
  gainAud: string | null
  marketMovementAud: string | null
  incomeAud: string | null
  costsAud: string | null
  currencyImpactAud: string | null
  sourceCompleteness: 'COMPLETE' | 'INCOMPLETE'
}

function amount(value: string | null, signed: boolean) {
  if (value === null) return null
  const magnitude =
    signed && typeof value === 'string' && value.startsWith('-')
      ? value.slice(1)
      : value
  if (!isAccountingAmount(magnitude))
    throw new Error('Fixture gain attribution contains an invalid amount')
  return new AccountingDecimal(value)
}

/** Reconciles caller-asserted components; it does not derive or verify attribution. */
export function reconcileFixtureGainAttribution(
  input: FixtureGainAttributionInput
) {
  if (!['COMPLETE', 'INCOMPLETE'].includes(input.sourceCompleteness))
    throw new Error('Fixture gain attribution completeness is invalid')
  const gain = amount(input.gainAud, true)
  const market = amount(input.marketMovementAud, true)
  const income = amount(input.incomeAud, false)
  const costs = amount(input.costsAud, false)
  const currency = amount(input.currencyImpactAud, true)
  const result = {
    methodology: 'fixture-aud-gain-attribution-v1' as const,
    inputVerification: 'CALLER_ASSERTED' as const,
    reportingCurrency: 'AUD' as const,
  }
  const unavailable = (
    reason: 'INCOMPLETE_SOURCE' | 'MISSING_COMPONENT' | 'DOES_NOT_RECONCILE'
  ) => ({ ...result, status: 'UNAVAILABLE' as const, reason })
  if (input.sourceCompleteness !== 'COMPLETE')
    return unavailable('INCOMPLETE_SOURCE')
  if (
    gain === null ||
    market === null ||
    income === null ||
    costs === null ||
    currency === null
  )
    return unavailable('MISSING_COMPONENT')
  if (!market.plus(income).minus(costs).plus(currency).eq(gain))
    return unavailable('DOES_NOT_RECONCILE')
  return {
    ...result,
    status: 'AVAILABLE' as const,
    gainAud: gain.toFixed(),
    marketMovementAud: market.toFixed(),
    incomeAud: income.toFixed(),
    costsAud: costs.toFixed(),
    currencyImpactAud: currency.toFixed(),
  }
}
