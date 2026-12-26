import { describe, expect, it } from 'vitest'
import { classifyFixtureFlow } from './fixture-flow-classification.js'
import { calculateFixturePerformance } from './fixture-performance.js'

const transfer = {
  type: 'TRANSFER' as const,
  sourceAccountId: 'a',
  destinationAccountId: 'b',
  principalAud: '1000',
}

describe('fixture-only selected-account flow classification', () => {
  it('classifies deposits and withdrawals as signed external contributions', () => {
    for (const [type, externalFlowAud] of [
      ['DEPOSIT', '12.5'],
      ['WITHDRAWAL', '-12.5'],
    ] as const) {
      expect(
        classifyFixtureFlow({
          selectedAccountIds: ['a'],
          event: { type, accountId: 'a', principalAud: '12.500' },
        })
      ).toEqual({
        methodology: 'fixture-scope-flow-v1',
        inputVerification: 'CALLER_ASSERTED',
        reportingCurrency: 'AUD',
        status: 'EXTERNAL',
        externalFlowAud,
      })
    }
  })

  it('cancels transfer principal only when both endpoints are selected', () => {
    expect(
      classifyFixtureFlow({ selectedAccountIds: ['a'], event: transfer })
    ).toMatchObject({ status: 'EXTERNAL', externalFlowAud: '-1000' })
    expect(
      classifyFixtureFlow({ selectedAccountIds: ['b'], event: transfer })
    ).toMatchObject({ status: 'EXTERNAL', externalFlowAud: '1000' })
    expect(
      classifyFixtureFlow({ selectedAccountIds: ['a', 'b'], event: transfer })
    ).toMatchObject({ status: 'INTERNAL' })
    expect(
      classifyFixtureFlow({ selectedAccountIds: ['c'], event: transfer })
    ).toMatchObject({ status: 'OUTSIDE_SCOPE' })
  })

  it('does not reclassify fees, income, trades, conversions or reinvestments as capital', () => {
    for (const type of [
      'TRADE',
      'INCOME',
      'FEE',
      'FX_CONVERSION',
      'REINVESTMENT',
    ] as const) {
      expect(
        classifyFixtureFlow({
          selectedAccountIds: ['a'],
          event: { type, accountId: 'a' },
        })
      ).toMatchObject({ status: 'INTERNAL' })
      expect(
        classifyFixtureFlow({
          selectedAccountIds: ['a'],
          event: { type, accountId: 'b' },
        })
      ).toMatchObject({ status: 'OUTSIDE_SCOPE' })
    }
  })

  it('requires an AUD principal for external flows but not internal transfers', () => {
    expect(
      classifyFixtureFlow({
        selectedAccountIds: ['a'],
        event: { ...transfer, principalAud: null },
      })
    ).toMatchObject({ status: 'UNAVAILABLE', reason: 'MISSING_PRINCIPAL_AUD' })
    expect(
      classifyFixtureFlow({
        selectedAccountIds: ['a', 'b'],
        event: { ...transfer, principalAud: null },
      })
    ).toMatchObject({ status: 'INTERNAL' })
    expect(
      classifyFixtureFlow({
        selectedAccountIds: ['a'],
        event: { type: 'DEPOSIT', accountId: 'a', principalAud: null },
      })
    ).toMatchObject({ status: 'UNAVAILABLE', reason: 'MISSING_PRINCIPAL_AUD' })
    expect(
      classifyFixtureFlow({
        selectedAccountIds: ['b'],
        event: { type: 'DEPOSIT', accountId: 'a', principalAud: null },
      })
    ).toMatchObject({ status: 'OUTSIDE_SCOPE' })
  })

  it('rejects invalid scopes, transfer identities and supplied principals', () => {
    for (const selectedAccountIds of [[], ['a', 'a'], [''], [' a']]) {
      expect(() =>
        classifyFixtureFlow({ selectedAccountIds, event: transfer })
      ).toThrow('account scope')
    }
    expect(() =>
      classifyFixtureFlow({
        selectedAccountIds: ['a'],
        event: { ...transfer, destinationAccountId: 'a' },
      })
    ).toThrow('distinct accounts')
    for (const principalAud of ['0', '-1', 'NaN', '1e3', '0.0000000000001']) {
      expect(() =>
        classifyFixtureFlow({
          selectedAccountIds: ['a'],
          event: { ...transfer, principalAud },
        })
      ).toThrow('positive accounting amount')
    }
  })

  it('can feed a caller-supplied external boundary into the fixture performance kernel', () => {
    const flow = classifyFixtureFlow({
      selectedAccountIds: ['b'],
      event: transfer,
    })
    if (flow.status !== 'EXTERNAL') throw new Error('Expected external flow')
    expect(
      calculateFixturePerformance({
        opening: { at: '2026-01-01T00:00:00Z', valueAud: '1000' },
        closing: { at: '2026-12-31T00:00:00Z', valueAud: '2310' },
        flows: [
          {
            at: '2026-06-01T00:00:00Z',
            beforeAud: '1100',
            externalFlowAud: flow.externalFlowAud,
            afterAud: '2100',
          },
        ],
        sourceCompleteness: 'COMPLETE',
      })
    ).toMatchObject({
      investmentGain: { status: 'AVAILABLE', value: '310' },
      timeWeightedReturn: { status: 'AVAILABLE', value: '0.210000000000' },
    })
  })

  it('keeps a transfer fee as a loss in source-only and combined scopes', () => {
    const source = classifyFixtureFlow({
      selectedAccountIds: ['a'],
      event: transfer,
    })
    if (source.status !== 'EXTERNAL') throw new Error('Expected external flow')
    const start = { at: '2026-01-01T00:00:00Z', valueAud: '2000' }
    const end = { at: '2026-12-31T00:00:00Z', valueAud: '995' }
    expect(
      calculateFixturePerformance({
        opening: start,
        closing: end,
        flows: [
          {
            at: '2026-06-01T00:00:00Z',
            beforeAud: '2000',
            externalFlowAud: source.externalFlowAud,
            afterAud: '1000',
          },
        ],
        sourceCompleteness: 'COMPLETE',
      })
    ).toMatchObject({
      investmentGain: { status: 'AVAILABLE', value: '-5' },
      timeWeightedReturn: { status: 'AVAILABLE', value: '-0.005000000000' },
    })
    expect(
      calculateFixturePerformance({
        opening: start,
        closing: { ...end, valueAud: '1995' },
        flows: [],
        sourceCompleteness: 'COMPLETE',
      })
    ).toMatchObject({
      investmentGain: { status: 'AVAILABLE', value: '-5' },
      timeWeightedReturn: { status: 'AVAILABLE', value: '-0.002500000000' },
    })
  })
})
