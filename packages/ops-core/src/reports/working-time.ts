import {
  isWorkingDay,
  type CalendarDate,
  type HolidayRow,
  type WeekendTable,
} from '../calendar/working-day'
import { dateKey, instantAt, minutesOf, nextDate, wallTime } from '../calendar/zoned'

/**
 * Working minutes between two instants (S33-T01), the TypeScript mirror of the SQL `ops.working_minutes_between`:
 * only desk hours on working days count; a Ramadan row for the day replaces the hours. Used by the parity test.
 */
export function workingMinutesBetween(
  from: Date,
  to: Date,
  i: {
    country: string
    tz: string
    holidays: readonly HolidayRow[]
    weekends: WeekendTable
    hours: { start: string; end: string }
    ramadanHours: { start: string; end: string }
  }
): number {
  if (to.getTime() <= from.getTime()) return 0
  const a = wallTime(from, i.tz)
  const b = wallTime(to, i.tz)
  let d: CalendarDate = { year: a.year, month: a.month, day: a.day }
  const last = dateKey({ year: b.year, month: b.month, day: b.day })
  let total = 0
  for (let k = 0; k < 400 && dateKey(d) <= last; k += 1) {
    if (isWorkingDay(d, i.country, i.holidays, i.weekends)) {
      const ram = i.holidays.find(
        (h) => h.country === i.country && h.date === dateKey(d) && h.kind === 'ramadan'
      )
      const win = ram
        ? { start: ram.hoursStart ?? i.ramadanHours.start, end: ram.hoursEnd ?? i.ramadanHours.end }
        : i.hours
      const s = instantAt(
        d,
        Math.floor(minutesOf(win.start) / 60),
        minutesOf(win.start) % 60,
        i.tz
      ).getTime()
      const e = instantAt(
        d,
        Math.floor(minutesOf(win.end) / 60),
        minutesOf(win.end) % 60,
        i.tz
      ).getTime()
      const lo = Math.max(s, from.getTime())
      const hi = Math.min(e, to.getTime())
      if (hi > lo) total += Math.floor((hi - lo) / 60_000)
    }
    d = nextDate(d)
  }
  return total
}
