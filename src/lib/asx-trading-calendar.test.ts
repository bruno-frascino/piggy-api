import { describe, expect, it } from 'vitest'
import { asxTradingSession, isAsxTradingDay } from './asx-trading-calendar.js'

describe('verified ASX cash trading calendar', () => {
  it.each([
    ['2026-04-03', false],
    ['2026-04-06', false],
    ['2026-04-27', true],
    ['2027-04-26', true],
    ['2026-08-03', true],
    ['2026-10-05', true],
    ['2026-12-25', false],
    ['2026-12-28', false],
    ['2027-03-26', false],
    ['2027-03-29', false],
    ['2027-12-27', false],
    ['2027-12-28', false],
    ['2026-11-21', false],
    ['2025-12-31', null],
    ['2028-01-03', null],
  ])(
    'uses the trading calendar, not NSW public holidays, for %s',
    (date, expected) => {
      expect(isAsxTradingDay(date)).toBe(expected)
    }
  )

  it.each([
    ['2026-11-22T22:58:59Z', 'CLOSED', '2026-11-20'],
    ['2026-11-22T22:59:00Z', 'TRANSITION', '2026-11-23'],
    ['2026-11-22T23:00:00Z', 'OPEN', '2026-11-23'],
    ['2026-11-23T04:59:59Z', 'OPEN', '2026-11-23'],
    ['2026-11-23T05:00:00Z', 'TRANSITION', '2026-11-23'],
    ['2026-11-23T05:21:29Z', 'TRANSITION', '2026-11-23'],
    ['2026-11-23T05:21:30Z', 'CLOSED', '2026-11-23'],
    ['2026-07-19T23:59:59Z', 'TRANSITION', '2026-07-20'],
    ['2026-07-20T00:00:00Z', 'OPEN', '2026-07-20'],
    ['2026-07-20T06:00:00Z', 'TRANSITION', '2026-07-20'],
    ['2026-04-06T01:00:00Z', 'CLOSED', '2026-04-02'],
    ['2026-11-21T02:00:00Z', 'CLOSED', '2026-11-20'],
    ['2026-12-24T03:09:59Z', 'OPEN', '2026-12-24'],
    ['2026-12-24T03:10:00Z', 'TRANSITION', '2026-12-24'],
    ['2027-12-31T06:00:00Z', 'TRANSITION', '2027-12-31'],
  ])(
    'classifies Sydney session boundaries at %s',
    (now, state, latestSessionDate) => {
      expect(asxTradingSession(new Date(now))).toMatchObject({
        state,
        latestSessionDate,
      })
    }
  )

  it('does not guess sessions outside calendar coverage', () => {
    expect(asxTradingSession(new Date('2028-01-03T02:00:00Z'))).toMatchObject({
      state: 'CALENDAR_UNAVAILABLE',
      latestSessionDate: null,
    })
    expect(
      asxTradingSession(new Date('2026-01-01T22:00:00Z')).latestSessionDate
    ).toBeNull()
    expect(() => asxTradingSession(new Date('invalid'))).toThrow(
      'Invalid ASX timestamp'
    )
    expect(() => isAsxTradingDay('2026-02-30')).toThrow(
      'Invalid ASX calendar date'
    )
  })
})
