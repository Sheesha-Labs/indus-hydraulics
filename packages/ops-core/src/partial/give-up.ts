import { addWorkingDays, workingDaysBetween, type CalendarDate } from '../calendar/working-day'
import type { Calendar } from '../followup/cadence'

/**
 * "To follow" lines (S23-T03, boards 158, 170; P15): a partial quotation goes now and the missing line follows.
 * The clock starts when the quotation is sent and gives up after N working days (default 10, Autopilot ›
 * Quotations) on the shared calendar; a person may extend it by M more working days (default 5). Pure: the
 * holidays and weekends are passed in.
 */
export type { Calendar }

const toDate = (k: string): CalendarDate => {
  const [y, m, d] = k.split('-').map(Number)
  return { year: y!, month: m!, day: d! }
}
const toKey = (c: CalendarDate) =>
  `${c.year}-${String(c.month).padStart(2, '0')}-${String(c.day).padStart(2, '0')}`

/** YYYY-MM-DD: N working days after the day the quotation was sent. */
export function giveUpDate(sentOn: string, workingDays: number, cal: Calendar): string {
  return toKey(addWorkingDays(toDate(sentOn), workingDays, cal.country, cal.holidays, cal.weekends))
}

/** "Day n of N": working days since sending (day 1 is the send day), against the clock's length. */
export function dayOfClock(
  today: string,
  sentOn: string,
  giveUpOn: string,
  cal: Calendar
): { day: number; of: number; label: string; due: boolean } {
  const of = workingDaysBetween(
    toDate(sentOn),
    toDate(giveUpOn),
    cal.country,
    cal.holidays,
    cal.weekends
  )
  const day = Math.min(
    of,
    1 + workingDaysBetween(toDate(sentOn), toDate(today), cal.country, cal.holidays, cal.weekends)
  )
  return { day, of, label: `Day ${day} of ${of}`, due: today >= giveUpOn }
}

/** The give-up date moved on by `workingDays` (the "5 more working days" choice). */
export function extendGiveUp(giveUpOn: string, workingDays: number, cal: Calendar): string {
  return giveUpDate(giveUpOn, workingDays, cal)
}
