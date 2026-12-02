import { isWorkingDay, ramadanWindow, type HolidayRow, type WeekendTable } from './working-day'
import { instantAt, minutesOf, nextDate, wallTime } from './zoned'

/**
 * The call-back promise (S19-T04, board 234/238): "we'll call you back within one working hour". The promise
 * counts working minutes inside desk hours (Settings › Sending, client hours; Ramadan rows shorten a day to their
 * hours); a request outside desk hours starts at the next opening. Weekends per country, public holidays and
 * closures from the calendar. Pure: holidays and weekends are passed in.
 *
 *   Mon 10:00, 60 min  → due Mon 11:00, alert (45) Mon 10:45
 *   Mon 17:30, 60 min  → 30 minutes left Monday → due Tue 09:30
 *   Fri 21:15          → due Mon 10:00 (after hours; the weekend skipped)
 *   a holiday 11:00    → due the next working day 10:00
 */
export interface PromiseRule {
  promiseMinutes: number
  /** When the reminder goes: this many working minutes after the start (45 → 15 minutes before a 60 promise). */
  alertMinutes: number
  hours: { start: string; end: string }
  holidays: readonly HolidayRow[]
  weekends: WeekendTable
  country?: string
  tz?: string
}

export interface CallbackPromise {
  dueAt: Date
  alertAt: Date
  /** Received outside desk hours (or on a non-working day): the promise starts at the next opening. */
  afterHours: boolean
}

type Day = { year: number; month: number; day: number }

function windowOf(d: Day, r: PromiseRule): { start: number; end: number } | null {
  const country = r.country ?? 'AE'
  if (!isWorkingDay(d, country, r.holidays, r.weekends)) return null
  const ram = ramadanWindow(d, country, r.holidays)
  const h = ram ?? r.hours
  return { start: minutesOf(h.start), end: minutesOf(h.end) }
}

/** The instant `minutes` working minutes after `from` (0 → the next opening when `from` is outside hours). */
export function addWorkingMinutes(from: Date, minutes: number, r: PromiseRule): Date {
  const tz = r.tz ?? 'Asia/Dubai'
  const w = wallTime(from, tz)
  let day: Day = { year: w.year, month: w.month, day: w.day }
  // Minute precision: a promise is shown to the minute.
  let cursor = w.hour * 60 + w.minute
  let left = minutes
  for (let i = 0; i < 400; i += 1) {
    const win = windowOf(day, r)
    if (win) {
      const at = Math.max(cursor, win.start)
      if (at < win.end) {
        const avail = win.end - at
        if (left <= avail) {
          const total = at + left
          return instantAt(day, Math.floor(total / 60), total % 60, tz)
        }
        left -= avail
      }
    }
    day = nextDate(day)
    cursor = 0
  }
  throw new Error('No working time within a year')
}

export function isWithinDeskHours(at: Date, r: PromiseRule): boolean {
  const w = wallTime(at, r.tz ?? 'Asia/Dubai')
  const win = windowOf({ year: w.year, month: w.month, day: w.day }, r)
  if (!win) return false
  const m = w.hour * 60 + w.minute
  return m >= win.start && m < win.end
}

export function callbackPromise(receivedAt: Date, r: PromiseRule): CallbackPromise {
  const alert = Math.min(Math.max(0, r.alertMinutes), r.promiseMinutes)
  return {
    dueAt: addWorkingMinutes(receivedAt, r.promiseMinutes, r),
    alertAt: addWorkingMinutes(receivedAt, alert, r),
    afterHours: !isWithinDeskHours(receivedAt, r),
  }
}
