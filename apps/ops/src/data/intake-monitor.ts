import 'server-only'
import { dailyIntake, type IntakeDay } from '../server/intake/inbox'

/**
 * The dark-run monitor card on Settings › Intake (S19-T06): the last seven days, written vs recorded vs waiting
 * and the slowest consume. While the route is 'both' every row should be recorded within minutes; a gap is what
 * the dark run exists to find before the S21 cutover.
 */
export interface IntakeMonitorCard {
  days: Array<IntakeDay & { label: string; slowest: string }>
  totals: { written: number; recorded: number; waiting: number }
}

const LABEL = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export function slowestLabel(s: number | null): string {
  if (s === null) return '—'
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.round(s / 60)} min`
  return `${Math.round(s / 360) / 10} h`
}

export async function getIntakeMonitorCard(now = new Date()): Promise<IntakeMonitorCard> {
  const days = await dailyIntake(7, undefined, now)
  return {
    days: days.map((d) => ({
      ...d,
      label: LABEL.format(new Date(`${d.day}T00:00:00Z`)).replace('Sept', 'Sep'),
      slowest: slowestLabel(d.slowestSeconds),
    })),
    totals: days.reduce(
      (t, d) => ({ written: t.written + d.written, recorded: t.recorded + d.recorded, waiting: t.waiting + d.waiting }),
      { written: 0, recorded: 0, waiting: 0 }
    ),
  }
}
