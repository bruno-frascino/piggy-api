import { describe, expect, it } from 'vitest'
import { calculateHistoricalAccountValuation } from './historical-account-valuation.js'
import { aggregateFixtureValuations } from './fixture-valuation-aggregate.js'
import { classifyFixtureFlow } from './fixture-flow-classification.js'
import { calculateFixturePerformance } from './fixture-performance.js'
import { reconcileFixtureGainAttribution } from './fixture-gain-attribution.js'
import { calculateFixtureXirr } from './fixture-xirr.js'
import { calculateFixtureRisk } from './fixture-risk.js'

const now = new Date('2027-01-02T00:00:00Z')

function accountValue(
  accountId: string,
  date: string,
  amount: string,
  currency = 'AUD'
) {
  const result = calculateHistoricalAccountValuation(
    {
      accountId,
      date,
      boundary: 'END_OF_DAY',
      timezone: 'Australia/Sydney',
      sourceFingerprint: `fixture-${accountId}`,
      openingStatementId: `opening-${accountId}`,
      auditNumber: 1,
      holdings: [],
      cash: [{ currency, amount, netExternalContribution: '0' }],
    },
    { prices: [], fx: [] },
    now
  )
  return {
    ...result,
    revisionId: `${accountId}-${date}`,
    revisionStatus: 'CURRENT' as const,
    accountEligibility: 'ELIGIBLE' as const,
  }
}

function selectedValue(date: string, a: string, b: string) {
  return aggregateFixtureValuations({
    date,
    selectedAccountIds: ['a', 'b'],
    valuations: [accountValue('a', date, a), accountValue('b', date, b)],
  })
}

describe('synthetic accounting foundation integration', () => {
  it('links account valuations, scope-aware flows, TWR and XIRR without counting an internal transfer', () => {
    const opening = selectedValue('2025-01-01', '1000', '0')
    const beforeDeposit = selectedValue('2026-01-01', '1100', '0')
    const afterDeposit = selectedValue('2026-01-01', '2100', '0')
    const afterTransfer = selectedValue('2026-01-01', '1600', '500')
    const closing = selectedValue('2027-01-01', '1760', '550')
    if (
      opening.status !== 'AVAILABLE' ||
      beforeDeposit.status !== 'AVAILABLE' ||
      afterDeposit.status !== 'AVAILABLE' ||
      afterTransfer.status !== 'AVAILABLE' ||
      closing.status !== 'AVAILABLE'
    )
      throw new Error('Expected complete synthetic valuations')
    expect(afterTransfer.totalValueAud).toBe(afterDeposit.totalValueAud)

    const deposit = classifyFixtureFlow({
      selectedAccountIds: ['a', 'b'],
      event: { type: 'DEPOSIT', accountId: 'a', principalAud: '1000' },
    })
    const transfer = classifyFixtureFlow({
      selectedAccountIds: ['a', 'b'],
      event: {
        type: 'TRANSFER',
        sourceAccountId: 'a',
        destinationAccountId: 'b',
        principalAud: '500',
      },
    })
    if (deposit.status !== 'EXTERNAL') throw new Error('Expected deposit flow')
    expect(transfer.status).toBe('INTERNAL')

    const performance = calculateFixturePerformance({
      opening: { at: '2025-01-01T00:00:00Z', valueAud: opening.totalValueAud },
      closing: { at: '2027-01-01T00:00:00Z', valueAud: closing.totalValueAud },
      flows: [
        {
          at: '2026-01-01T00:00:00Z',
          beforeAud: beforeDeposit.totalValueAud,
          externalFlowAud: deposit.externalFlowAud,
          afterAud: afterDeposit.totalValueAud,
        },
      ],
      sourceCompleteness: 'COMPLETE',
    })
    expect(performance).toMatchObject({
      inputVerification: 'CALLER_ASSERTED',
      investmentGain: { status: 'AVAILABLE', value: '310' },
      timeWeightedReturn: { status: 'AVAILABLE', value: '0.210000000000' },
    })
    if (performance.investmentGain.status !== 'AVAILABLE')
      throw new Error('Expected synthetic investment gain')
    const attribution = {
      gainAud: performance.investmentGain.value,
      marketMovementAud: '270',
      incomeAud: '50',
      costsAud: '15',
      currencyImpactAud: '5',
      sourceCompleteness: 'COMPLETE' as const,
    }
    expect(reconcileFixtureGainAttribution(attribution)).toMatchObject({
      status: 'AVAILABLE',
      gainAud: '310',
      inputVerification: 'CALLER_ASSERTED',
    })
    expect(
      reconcileFixtureGainAttribution({ ...attribution, costsAud: '30' })
    ).toMatchObject({ status: 'UNAVAILABLE', reason: 'DOES_NOT_RECONCILE' })
    expect(
      calculateFixtureXirr({
        opening: { date: '2025-01-01', valueAud: opening.totalValueAud },
        closing: { date: '2027-01-01', valueAud: closing.totalValueAud },
        flows: [
          { date: '2026-01-01', externalFlowAud: deposit.externalFlowAud },
        ],
        sourceCompleteness: 'COMPLETE',
      })
    ).toMatchObject({
      inputVerification: 'CALLER_ASSERTED',
      status: 'AVAILABLE',
      value: '0.100000000000',
    })
  })

  it('does not feed a missing FX valuation into a selected-account total', () => {
    const result = aggregateFixtureValuations({
      date: '2026-01-01',
      selectedAccountIds: ['a', 'b'],
      valuations: [
        accountValue('a', '2026-01-01', '100'),
        accountValue('b', '2026-01-01', '100', 'USD'),
      ],
    })
    expect(result).toMatchObject({
      status: 'UNAVAILABLE',
      issues: [{ accountId: 'b', reason: 'INCOMPLETE_VALUATION' }],
    })
    expect(result).not.toHaveProperty('totalValueAud')
  })

  it('includes a closing-day deposit once in the dated fixture return', () => {
    const opening = selectedValue('2025-01-01', '1000', '0')
    const closing = selectedValue('2026-01-01', '1400', '200')
    const deposit = classifyFixtureFlow({
      selectedAccountIds: ['a', 'b'],
      event: { type: 'DEPOSIT', accountId: 'b', principalAud: '500' },
    })
    if (
      opening.status !== 'AVAILABLE' ||
      closing.status !== 'AVAILABLE' ||
      deposit.status !== 'EXTERNAL'
    )
      throw new Error('Expected complete synthetic inputs')

    expect(
      calculateFixtureXirr({
        opening: { date: '2025-01-01', valueAud: opening.totalValueAud },
        closing: { date: '2026-01-01', valueAud: closing.totalValueAud },
        flows: [
          { date: '2026-01-01', externalFlowAud: deposit.externalFlowAud },
        ],
        sourceCompleteness: 'COMPLETE',
      })
    ).toMatchObject({
      inputVerification: 'CALLER_ASSERTED',
      status: 'AVAILABLE',
      value: '0.100000000000',
    })
  })

  it('feeds daily flow-adjusted fixture returns into risk rather than treating a deposit as return', () => {
    const daily = Array.from({ length: 30 }, (_, index) => {
      const start = new Date(
        Date.parse('2025-01-01T00:00:00Z') + index * 86_400_000
      )
      const end = new Date(start.getTime() + 86_400_000)
      const dayWithDeposit = index === 14
      const startValue = index <= 14 ? '1000' : '1500'
      const endValue = index < 14 ? '1000' : '1500'
      const result = calculateFixturePerformance({
        opening: { at: start.toISOString(), valueAud: startValue },
        closing: { at: end.toISOString(), valueAud: endValue },
        flows: dayWithDeposit
          ? [
              {
                at: new Date(start.getTime() + 43_200_000).toISOString(),
                beforeAud: '1000',
                externalFlowAud: '500',
                afterAud: '1500',
              },
            ]
          : [],
        sourceCompleteness: 'COMPLETE',
      })
      if (result.timeWeightedReturn.status !== 'AVAILABLE')
        throw new Error('Expected daily fixture return')
      return {
        date: end.toISOString().slice(0, 10),
        returnFraction: result.timeWeightedReturn.value,
      }
    })
    expect(
      calculateFixtureRisk({
        startDate: '2025-01-01',
        endDate: '2025-01-31',
        calendar: 'CALENDAR_DAYS',
        samples: daily,
        sourceCompleteness: 'COMPLETE',
        annualRiskFreeFraction: '0',
      })
    ).toMatchObject({
      inputVerification: 'CALLER_ASSERTED',
      maxDrawdown: { status: 'AVAILABLE', value: '0.000000000000' },
      annualizedVolatility: { status: 'AVAILABLE', value: '0.000000000000' },
      sharpeRatio: { status: 'UNAVAILABLE', reason: 'ZERO_VARIANCE' },
    })
  })
})
