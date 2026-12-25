import { isAccountingDate } from './accounting-values.js'

export const RBA_CALENDAR_VERSION = 'rba-nsw-2026-2027-v1'

// https://www.rba.gov.au/schedules-events/bank-holidays/
// https://www.nsw.gov.au/about-nsw/public-holidays (verified 23 November 2026).
const holidays = new Set([
  '2026-01-01',
  '2026-01-26',
  '2026-04-03',
  '2026-04-06',
  '2026-04-27',
  '2026-06-08',
  '2026-08-03',
  '2026-10-05',
  '2026-12-25',
  '2026-12-28',
  '2027-01-01',
  '2027-01-26',
  '2027-03-26',
  '2027-03-29',
  '2027-04-26',
  '2027-06-14',
  '2027-08-02',
  '2027-10-04',
  '2027-12-27',
  '2027-12-28',
])

export function isRbaPublicationDay(date: string): boolean | null {
  if (!isAccountingDate(date)) throw new Error('Invalid RBA calendar date')
  if (date < '2026-01-01' || date > '2027-12-31') return null
  const weekday = new Date(date).getUTCDay()
  return weekday !== 0 && weekday !== 6 && !holidays.has(date)
}

export function rbaBusinessDaysBetween(
  from: string,
  to: string
): number | null {
  if (!isAccountingDate(from) || !isAccountingDate(to) || from > to)
    throw new Error('Invalid RBA observation date range')
  if (isRbaPublicationDay(from) === null || isRbaPublicationDay(to) === null)
    return null
  let days = 0
  const cursor = new Date(from)
  while (cursor.toISOString().slice(0, 10) < to) {
    cursor.setUTCDate(cursor.getUTCDate() + 1)
    if (isRbaPublicationDay(cursor.toISOString().slice(0, 10))) days += 1
  }
  return days
}
