import { instantAt, wallTime } from '../calendar/zoned'

/** Report periods in Asia/Dubai (S33-T01): this quarter, the last 6 months, the last 12 months; month keys. */
export type ReportPeriod = 'quarter' | '6m' | '12m'

export const PERIOD_LABEL: Readonly<Record<ReportPeriod, string>> = {
  quarter: 'Quarter',
  '6m': 'Last 6 months',
  '12m': '12 months',
}

export function periodStart(p: ReportPeriod, now: Date): Date {
  const w = wallTime(now, 'Asia/Dubai')
  if (p === 'quarter') {
    const m = Math.floor((w.month - 1) / 3) * 3 + 1
    return instantAt({ year: w.year, month: m, day: 1 }, 0, 0, 'Asia/Dubai')
  }
  const back = p === '6m' ? 5 : 11
  const d = new Date(Date.UTC(w.year, w.month - 1 - back, 1))
  return instantAt(
    { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: 1 },
    0,
    0,
    'Asia/Dubai'
  )
}

/** "2026-11" for an instant, in Dubai. */
export function monthKey(d: Date): string {
  const w = wallTime(d, 'Asia/Dubai')
  return `${w.year}-${String(w.month).padStart(2, '0')}`
}

/** The month keys from `from` to `now`, oldest first. */
export function monthKeys(from: Date, now: Date): string[] {
  const out: string[] = []
  const a = wallTime(from, 'Asia/Dubai')
  const b = wallTime(now, 'Asia/Dubai')
  for (
    let y = a.year, m = a.month;
    y < b.year || (y === b.year && m <= b.month);
    m === 12 ? ((m = 1), (y += 1)) : (m += 1)
  )
    out.push(`${y}-${String(m).padStart(2, '0')}`)
  return out
}
