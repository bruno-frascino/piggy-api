import { describe, expect, it } from 'vitest'
import { reconcileFixtureGainAttribution } from './fixture-gain-attribution.js'

const input = {
  gainAud: '310',
  marketMovementAud: '270',
  incomeAud: '50',
  costsAud: '15',
  currencyImpactAud: '5',
  sourceCompleteness: 'COMPLETE' as const,
}

describe('fixture gain attribution', () => {
  it('reconciles caller-asserted market movement, income, costs and currency', () => {
    expect(reconcileFixtureGainAttribution(input)).toEqual({
      methodology: 'fixture-aud-gain-attribution-v1',
      inputVerification: 'CALLER_ASSERTED',
      reportingCurrency: 'AUD',
      status: 'AVAILABLE',
      gainAud: '310',
      marketMovementAud: '270',
      incomeAud: '50',
      costsAud: '15',
      currencyImpactAud: '5',
    })
  })

  it('handles signed losses and exact twelve-place reconciliation', () => {
    expect(
      reconcileFixtureGainAttribution({
        ...input,
        gainAud: '-10.000000000001',
        marketMovementAud: '-11.000000000001',
        incomeAud: '2',
        costsAud: '1',
        currencyImpactAud: '0',
      })
    ).toMatchObject({ status: 'AVAILABLE', gainAud: '-10.000000000001' })
    const maximum = '99999999999999999999999999.999999999999'
    expect(
      reconcileFixtureGainAttribution({
        ...input,
        gainAud: maximum,
        marketMovementAud: maximum,
        incomeAud: '0',
        costsAud: '0',
        currencyImpactAud: '0',
      })
    ).toMatchObject({ status: 'AVAILABLE', gainAud: maximum })
  })

  it('does not report partial attribution for missing, incomplete or mismatched inputs', () => {
    for (const [changes, reason] of [
      [{ incomeAud: null }, 'MISSING_COMPONENT'],
      [{ sourceCompleteness: 'INCOMPLETE' as const }, 'INCOMPLETE_SOURCE'],
      [{ gainAud: '311' }, 'DOES_NOT_RECONCILE'],
    ] as const) {
      const result = reconcileFixtureGainAttribution({ ...input, ...changes })
      expect(result).toMatchObject({ status: 'UNAVAILABLE', reason })
      expect(result).not.toHaveProperty('gainAud')
      expect(result).not.toHaveProperty('marketMovementAud')
    }
  })

  it.each([
    { incomeAud: '-1' },
    { costsAud: '-1' },
    { marketMovementAud: '1e3' },
    { currencyImpactAud: '0.0000000000001' },
    { gainAud: '100000000000000000000000000' },
  ])('rejects invalid or out-of-range amounts: %j', (changes) => {
    expect(() =>
      reconcileFixtureGainAttribution({ ...input, ...changes })
    ).toThrow('invalid amount')
  })
})
