import { describe, expect, it } from 'vitest'
import { rbaBusinessDaysBetween } from './rba-publication-calendar.js'

describe('RBA publication business-day age', () => {
  it.each([
    ['2026-11-20', '2026-11-23', 1],
    ['2026-11-17', '2026-11-20', 3],
    ['2026-11-16', '2026-11-20', 4],
    ['2026-04-02', '2026-04-07', 1],
    ['2026-07-31', '2026-08-04', 1],
    ['2026-04-24', '2026-04-28', 1],
    ['2026-12-24', '2026-12-29', 1],
    ['2026-12-31', '2027-01-04', 1],
    ['2027-12-24', '2027-12-29', 1],
  ])('counts %s to %s as %i publication days', (from, to, days) => {
    expect(rbaBusinessDaysBetween(from, to)).toBe(days)
  })

  it('does not guess outside the verified calendar coverage', () => {
    expect(rbaBusinessDaysBetween('2025-12-31', '2026-01-02')).toBeNull()
    expect(rbaBusinessDaysBetween('2027-12-31', '2028-01-03')).toBeNull()
  })
})
