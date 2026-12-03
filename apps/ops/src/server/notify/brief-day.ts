import 'server-only'
import { instantAt, isWorkingDay, localDateKey, wallTime, type WeekendTable } from '@indus/ops-core'
import { holidaysFor } from '../mail-send/slot'
import { getSetting } from '../settings/get'

/** Today in Dubai is a UAE working day (weekends from settings, holidays from the calendar). */
export async function isBriefDay(at = new Date()): Promise<boolean> {
  const [holidays, weekends] = await Promise.all([
    holidaysFor(['AE'], at, 2),
    getSetting('calendar.country_weekends'),
  ])
  const w = wallTime(at, 'Asia/Dubai')
  return isWorkingDay(
    { year: w.year, month: w.month, day: w.day },
    'AE',
    holidays,
    weekends as WeekendTable
  )
}

/** The instant today's Dubai clock reads hh:mm. */
export function todayAt(hhmm: string, at = new Date()): string {
  const w = wallTime(at, 'Asia/Dubai')
  const [h, m] = hhmm.split(':').map(Number) as [number, number]
  return instantAt({ year: w.year, month: w.month, day: w.day }, h, m, 'Asia/Dubai').toISOString()
}

export function dubaiDate(at = new Date()): string {
  return localDateKey(at, 'Asia/Dubai')
}
