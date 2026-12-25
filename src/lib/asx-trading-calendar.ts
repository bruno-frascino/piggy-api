import { isAccountingDate } from './accounting-values.js'
import { sydneyCalendarDate } from './accounting-preview.js'

export const ASX_CALENDAR_VERSION = 'asx-cash-2026-2027-v1'

// ASX Trade calendar and cash-market phases, verified 23 November 2026:
// https://www.asx.com.au/markets/market-resources/trading-hours-calendar/cash-market-trading-hours/trading-calendar
// https://www.asx.com.au/markets/market-resources/trading-hours-calendar/cash-market-trading-hours
const closedDates = new Set([
  '2026-01-01',
  '2026-01-26',
  '2026-04-03',
  '2026-04-06',
  '2026-06-08',
  '2026-12-25',
  '2026-12-28',
  '2027-01-01',
  '2027-01-26',
  '2027-03-26',
  '2027-03-29',
  '2027-06-14',
  '2027-12-27',
  '2027-12-28',
])
const earlyDates = new Set([
  '2026-12-24',
  '2026-12-31',
  '2027-12-24',
  '2027-12-31',
])

export function isAsxTradingDay(date: string): boolean | null {
  if (!isAccountingDate(date)) throw new Error('Invalid ASX calendar date')
  if (date < '2026-01-01' || date > '2027-12-31') return null
  const day = new Date(date).getUTCDay()
  return day !== 0 && day !== 6 && !closedDates.has(date)
}

function sydneySeconds(date: Date): number {
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const number = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value)
  return number('hour') * 3600 + number('minute') * 60 + number('second')
}

export interface AsxTradingSession {
  state: 'OPEN' | 'TRANSITION' | 'CLOSED' | 'CALENDAR_UNAVAILABLE'
  date: string
  latestSessionDate: string | null
  earlyClose: boolean
  calendarVersion: typeof ASX_CALENDAR_VERSION
}

export function asxTradingSession(now: Date): AsxTradingSession {
  if (!Number.isFinite(now.getTime())) throw new Error('Invalid ASX timestamp')
  const date = sydneyCalendarDate(now)
  const tradingDay = isAsxTradingDay(date)
  const seconds = sydneySeconds(now)
  const earlyClose = earlyDates.has(date)
  let state: AsxTradingSession['state'] = 'CLOSED'
  if (tradingDay === null) state = 'CALENDAR_UNAVAILABLE'
  else if (tradingDay) {
    const normalEnd = earlyClose ? 14 * 3600 + 10 * 60 : 16 * 3600
    // Exclude the randomized opening and the closing/post-close auctions.
    // The early-day calendar verifies normal trading only, not auction timings.
    if (seconds >= 10 * 3600 && seconds < normalEnd) state = 'OPEN'
    else if (
      seconds >= 9 * 3600 + 59 * 60 &&
      (earlyClose || seconds < 16 * 3600 + 21 * 60 + 30)
    )
      state = 'TRANSITION'
  }
  const cursor = new Date(date)
  if (tradingDay && seconds < 9 * 3600 + 59 * 60)
    cursor.setUTCDate(cursor.getUTCDate() - 1)
  while (isAsxTradingDay(cursor.toISOString().slice(0, 10)) === false)
    cursor.setUTCDate(cursor.getUTCDate() - 1)
  const latest = cursor.toISOString().slice(0, 10)
  return {
    state,
    date,
    earlyClose,
    calendarVersion: ASX_CALENDAR_VERSION,
    latestSessionDate: isAsxTradingDay(latest) === null ? null : latest,
  }
}
