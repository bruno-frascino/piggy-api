import { describe, expect, it } from 'vitest'
import { calculateHistoricalAccountValuation } from './historical-account-valuation.js'
import { aggregateFixtureValuations } from './fixture-valuation-aggregate.js'

const valuation = {
  accountId: 'a',
  revisionId: 'revision-a',
  revisionStatus: 'CURRENT' as const,
  accountEligibility: 'ELIGIBLE' as const,
  date: '2026-10-06',
  boundary: 'END_OF_DAY' as const,
  timezone: 'Australia/Sydney' as const,
  reportingCurrency: 'AUD' as const,
  methodologyVersion: 'aud-historical-calculation-v1' as const,
  inputVerification: 'CALLER_ASSERTED' as const,
  completeness: 'COMPLETE' as const,
  totalValueAud: '1000.000000000001',
}
const second = {
  ...valuation,
  accountId: 'b',
  revisionId: 'revision-b',
  totalValueAud: '2.5',
}
const input = {
  date: valuation.date,
  selectedAccountIds: ['a', 'b'],
  valuations: [valuation, second],
}

describe('fixture-only selected-account valuation aggregation', () => {
  it('sums only explicit eligible current complete revisions without losing precision', () => {
    expect(aggregateFixtureValuations(input)).toMatchObject({
      status: 'AVAILABLE',
      inputVerification: 'CALLER_ASSERTED',
      reportingCurrency: 'AUD',
      totalValueAud: '1002.500000000001',
      selectedAccountIds: ['a', 'b'],
      provenance: [
        { accountId: 'a', revisionId: 'revision-a' },
        { accountId: 'b', revisionId: 'revision-b' },
      ],
    })
  })

  it('preserves a complete zero value rather than treating it as missing', () => {
    expect(
      aggregateFixtureValuations({
        ...input,
        selectedAccountIds: ['a'],
        valuations: [{ ...valuation, totalValueAud: '0' }],
      })
    ).toMatchObject({ status: 'AVAILABLE', totalValueAud: '0' })
  })

  it('sums the maximum bounded account totals exactly', () => {
    const totalValueAud = `${'9'.repeat(100)}.999999999999`
    const valuations = Array.from({ length: 1000 }, (_, index) => ({
      ...valuation,
      accountId: `account-${index}`,
      revisionId: `revision-${index}`,
      totalValueAud,
    }))
    const scaled = BigInt(totalValueAud.replace('.', '')) * 1000n
    const whole = scaled / 1_000_000_000_000n
    const fraction = (scaled % 1_000_000_000_000n)
      .toString()
      .padStart(12, '0')
      .replace(/0+$/, '')
    expect(
      aggregateFixtureValuations({
        date: input.date,
        selectedAccountIds: valuations.map((item) => item.accountId),
        valuations,
      })
    ).toMatchObject({
      status: 'AVAILABLE',
      totalValueAud: `${whole}.${fraction}`,
    })
  })

  it('reports absent accounts instead of emitting a partial total', () => {
    const result = aggregateFixtureValuations({
      ...input,
      valuations: [valuation],
    })
    expect(result).toMatchObject({
      status: 'UNAVAILABLE',
      issues: [{ accountId: 'b', reason: 'MISSING_ACCOUNT' }],
    })
    expect(result).not.toHaveProperty('totalValueAud')
  })

  it('refuses ineligible, unknown, stale, superseded, wrong-date or incomplete values', () => {
    for (const [changes, reason] of [
      [{ accountEligibility: 'INELIGIBLE' as const }, 'INELIGIBLE_ACCOUNT'],
      [{ accountEligibility: 'UNKNOWN' as const }, 'UNKNOWN_ELIGIBILITY'],
      [{ revisionStatus: 'STALE' as const }, 'STALE_REVISION'],
      [{ revisionStatus: 'SUPERSEDED' as const }, 'SUPERSEDED_REVISION'],
      [{ date: '2026-10-05' }, 'WRONG_VALUATION_DATE'],
      [{ completeness: 'INCOMPLETE' as const }, 'INCOMPLETE_VALUATION'],
      [{ totalValueAud: null }, 'MISSING_TOTAL'],
    ] as const) {
      const result = aggregateFixtureValuations({
        ...input,
        valuations: [valuation, { ...second, ...changes }],
      })
      expect(result).toMatchObject({
        status: 'UNAVAILABLE',
        issues: [{ accountId: 'b', reason }],
      })
      expect(result).not.toHaveProperty('totalValueAud')
    }
  })

  it('rejects duplicate or unselected accounts, revisions, metadata and malformed totals', () => {
    expect(() =>
      aggregateFixtureValuations({ ...input, selectedAccountIds: [] })
    ).toThrow('unique account scope')
    expect(() =>
      aggregateFixtureValuations({
        ...input,
        selectedAccountIds: Array.from(
          { length: 1001 },
          (_, index) => `a-${index}`
        ),
      })
    ).toThrow('unique account scope')
    expect(() =>
      aggregateFixtureValuations({ ...input, selectedAccountIds: ['a', 'a'] })
    ).toThrow('unique account scope')
    expect(() =>
      aggregateFixtureValuations({
        ...input,
        valuations: [valuation, valuation],
      })
    ).toThrow('identity, metadata or total')
    expect(() =>
      aggregateFixtureValuations({
        ...input,
        valuations: [
          valuation,
          { ...second, revisionId: valuation.revisionId },
        ],
      })
    ).toThrow('identity, metadata or total')
    expect(() =>
      aggregateFixtureValuations({
        ...input,
        valuations: [valuation, { ...second, accountId: 'c' }],
      })
    ).toThrow('identity, metadata or total')
    for (const totalValueAud of [
      '-1',
      'NaN',
      '1e3',
      '0.0000000000001',
      '1'.repeat(101),
    ]) {
      expect(() =>
        aggregateFixtureValuations({
          ...input,
          valuations: [valuation, { ...second, totalValueAud }],
        })
      ).toThrow('identity, metadata or total')
    }
  })

  it('accepts a fixture valuation produced by the historical calculation', () => {
    const calculated = calculateHistoricalAccountValuation(
      {
        accountId: 'a',
        date: '2026-10-06',
        boundary: 'END_OF_DAY',
        timezone: 'Australia/Sydney',
        sourceFingerprint: 'fingerprint',
        openingStatementId: 'opening',
        auditNumber: 1,
        holdings: [],
        cash: [
          { currency: 'AUD', amount: '100', netExternalContribution: '100' },
        ],
      },
      { prices: [], fx: [] },
      new Date('2026-10-08T00:00:00Z')
    )
    expect(
      aggregateFixtureValuations({
        date: calculated.date,
        selectedAccountIds: ['a'],
        valuations: [
          {
            ...calculated,
            revisionId: 'revision-a',
            revisionStatus: 'CURRENT',
            accountEligibility: 'ELIGIBLE',
          },
        ],
      })
    ).toMatchObject({ status: 'AVAILABLE', totalValueAud: '100' })
  })
})
