import { instantAt, wallTime } from '../calendar/zoned'
import { HOURS_BASED, type OverdueType } from './sla'

/**
 * Overdue ageing and formatting (S33-T02, board 53). Hours-based rules (lines to review, call-backs, proposals)
 * measure overdue in working minutes, converted to working days at the desk-day length; the rest measure real
 * time since the due moment.
 */
export const AGEING_BUCKETS = [
  'Under 1 day',
  '1–3 days',
  '4–7 days',
  '8–14 days',
  'Over 14 days',
] as const
export type AgeingBucket = (typeof AGEING_BUCKETS)[number]

export type OverdueBasis = 'hours' | 'days'

export const basisOf = (t: OverdueType): OverdueBasis => (HOURS_BASED.has(t) ? 'hours' : 'days')

/** Overdue in days: working days for hours-based items (at `deskMinutes` a day), calendar days otherwise. */
export function overdueDays(minutes: number, basis: OverdueBasis, deskMinutes: number): number {
  const m = Math.max(0, minutes)
  return basis === 'hours' ? m / Math.max(1, deskMinutes) : m / 1440
}

export function bucketOf(minutes: number, basis: OverdueBasis, deskMinutes: number): AgeingBucket {
  const d = overdueDays(minutes, basis, deskMinutes)
  if (d < 1) return 'Under 1 day'
  if (d < 4) return '1–3 days'
  if (d < 8) return '4–7 days'
  if (d < 15) return '8–14 days'
  return 'Over 14 days'
}

/** "18 days", "1 day", or "1 h 12 m" under a day. */
export function formatOverdue(minutes: number, basis: OverdueBasis, deskMinutes: number): string {
  const d = Math.floor(overdueDays(minutes, basis, deskMinutes))
  if (d >= 1) return `${d} day${d === 1 ? '' : 's'}`
  const m = Math.max(0, Math.round(minutes))
  const h = Math.floor(m / 60)
  return h ? `${h} h ${m % 60} m` : `${m} m`
}

/** The overdue chip: warn under 7 days, bad from 7. */
export function overdueTone(
  minutes: number,
  basis: OverdueBasis,
  deskMinutes: number
): 'warn' | 'bad' {
  return overdueDays(minutes, basis, deskMinutes) >= 7 ? 'bad' : 'warn'
}

/** Minutes in a desk day from "HH:MM" bounds. */
export function deskMinutesOf(hours: { start: string; end: string }): number {
  const toMin = (s: string) => {
    const [h, m] = s.split(':').map(Number) as [number, number]
    return h * 60 + m
  }
  return Math.max(1, toMin(hours.end) - toMin(hours.start))
}

/** Monday 00:00 of the week holding `now`, in the zone (the "+n since Monday" KPI). */
export function overdueWeekStart(now: Date, tz = 'Asia/Dubai'): Date {
  const w = wallTime(now, tz)
  const back = (w.weekday + 6) % 7
  const d = new Date(Date.UTC(w.year, w.month - 1, w.day - back))
  return instantAt(
    { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() },
    0,
    0,
    tz
  )
}

export interface OverdueItemLike {
  itemType: OverdueType
  waitsOn: 'owner' | 'helper' | 'assistant'
  waitsOnUserId: string | null
  overdueMinutes: number
  value: number | null
  dueAt: string | null
  createdAt: string | null
  ref: string | null
}

export interface OverdueKpis {
  count: number
  sinceMonday: number
  oldest: { text: string; ref: string | null } | null
  valueAtRisk: number
  receivables: { total: number; count: number }
  /** Percent of today's due items handled on time; null when nothing fell due today. */
  withinSlaPct: number | null
}

/**
 * The five KPIs. Within SLA today = items handled today ÷ (handled today + items that fell due today and are now
 * overdue); handled counts come from the source tables (replies, quotations sent, calls made, proposals decided).
 */
export function overdueKpis(
  items: readonly OverdueItemLike[],
  o: { now: Date; deskMinutes: number; handledToday: number; tz?: string }
): OverdueKpis {
  const tz = o.tz ?? 'Asia/Dubai'
  const monday = overdueWeekStart(o.now, tz).getTime()
  const today = wallTime(o.now, tz)
  const isToday = (iso: string | null) => {
    if (!iso) return false
    const w = wallTime(new Date(iso), tz)
    return w.year === today.year && w.month === today.month && w.day === today.day
  }
  let oldest: OverdueItemLike | null = null
  let oldestDays = -1
  for (const i of items) {
    const d = overdueDays(i.overdueMinutes, basisOf(i.itemType), o.deskMinutes)
    if (d > oldestDays) {
      oldestDays = d
      oldest = i
    }
  }
  const invoices = items.filter((i) => i.itemType === 'invoice')
  const dueTodayOverdue = items.filter((i) => isToday(i.dueAt)).length
  const denominator = o.handledToday + dueTodayOverdue
  return {
    count: items.length,
    sinceMonday: items.filter((i) => i.createdAt && new Date(i.createdAt).getTime() >= monday)
      .length,
    oldest: oldest
      ? {
          text: formatOverdue(oldest.overdueMinutes, basisOf(oldest.itemType), o.deskMinutes),
          ref: oldest.ref,
        }
      : null,
    valueAtRisk: items
      .filter((i) => i.itemType === 'quotation_not_sent' || i.itemType === 'invoice')
      .reduce((s, i) => s + (i.value ?? 0), 0),
    receivables: {
      total: invoices.reduce((s, i) => s + (i.value ?? 0), 0),
      count: invoices.length,
    },
    withinSlaPct: denominator ? Math.round((o.handledToday / denominator) * 100) : null,
  }
}

export interface HeatPerson {
  id: string
  label: string
}

/** Rows by type, columns by person then the Assistant; totals row and column. */
export function waitsOnMatrix(
  items: readonly OverdueItemLike[],
  types: readonly OverdueType[],
  people: readonly HeatPerson[]
): {
  rows: Array<{ type: OverdueType; values: number[]; total: number }>
  totals: number[]
  total: number
} {
  const col = (i: OverdueItemLike) =>
    i.waitsOn === 'assistant' ? people.length : people.findIndex((p) => p.id === i.waitsOnUserId)
  const rows = types.map((type) => {
    const values = Array.from({ length: people.length + 1 }, () => 0)
    for (const i of items) {
      if (i.itemType !== type) continue
      const c = col(i)
      if (c >= 0) values[c]! += 1
    }
    return { type, values, total: values.reduce((a, b) => a + b, 0) }
  })
  const totals = Array.from({ length: people.length + 1 }, (_, c) =>
    rows.reduce((s, r) => s + r.values[c]!, 0)
  )
  return { rows, totals, total: totals.reduce((a, b) => a + b, 0) }
}
