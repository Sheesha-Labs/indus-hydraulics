import { instantAt, localDateKey, wallTime } from '../calendar/zoned'

/**
 * Board 56's week grid (S30-T05): five day columns Monday to Friday of the Dubai week (the UAE weekend is Saturday
 * and Sunday), rows 08:00 to 17:00 in 30-minute slots. Pure geometry: the calendar component turns slot numbers
 * into fixed class lookups.
 */
export const GRID_TZ = 'Asia/Dubai'
export const GRID_START_MIN = 8 * 60
export const GRID_END_MIN = 17 * 60
export const SLOT_MIN = 30
export const SLOTS = (GRID_END_MIN - GRID_START_MIN) / SLOT_MIN
export const DAYS = 5

type Ymd = { year: number; month: number; day: number }

const ymdOf = (key: string): Ymd => {
  const [year, month, day] = key.split('-').map(Number) as [number, number, number]
  return { year, month, day }
}
const keyOf = (d: Ymd) =>
  `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
const weekdayOf = (d: Ymd) => new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay()

function addDays(d: Ymd, n: number): Ymd {
  const t = new Date(Date.UTC(d.year, d.month - 1, d.day + n))
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() }
}

/** The Monday (`YYYY-MM-DD`) of the Dubai week holding `at`; a Saturday or Sunday belongs to the week after. */
export function weekOf(at: Date): string {
  const d = ymdOf(localDateKey(at, GRID_TZ))
  const wd = weekdayOf(d)
  const back = wd === 0 ? -1 : wd === 6 ? -2 : wd - 1
  return keyOf(addDays(d, -back))
}

/** The five working dates of the week starting `monday`. */
export function weekDays(monday: string): string[] {
  const m = ymdOf(monday)
  return Array.from({ length: DAYS }, (_, i) => keyOf(addDays(m, i)))
}

/** The week's bounds as instants: Monday 00:00 to Saturday 00:00 Dubai. */
export function weekBounds(monday: string): { from: Date; to: Date } {
  const m = ymdOf(monday)
  return { from: instantAt(m, 0, 0, GRID_TZ), to: instantAt(addDays(m, 5), 0, 0, GRID_TZ) }
}

export function shiftWeek(monday: string, weeks: number): string {
  return keyOf(addDays(ymdOf(monday), weeks * 7))
}

export type SlotPlace =
  | { kind: 'grid'; day: number; slot: number; offsetMin: number }
  | { kind: 'earlier' | 'later'; day: number }
  | { kind: 'outside' }

/**
 * Where an instant sits in the week: a grid slot (0-based day and slot, minutes into the slot), the day's Earlier
 * or Later strip (before 08:00, at or after 17:00), or outside the week.
 */
export function slotFor(at: Date, monday: string): SlotPlace {
  const day = weekDays(monday).indexOf(localDateKey(at, GRID_TZ))
  if (day < 0) return { kind: 'outside' }
  const w = wallTime(at, GRID_TZ)
  const m = w.hour * 60 + w.minute
  if (m < GRID_START_MIN) return { kind: 'earlier', day }
  if (m >= GRID_END_MIN) return { kind: 'later', day }
  const from = m - GRID_START_MIN
  return { kind: 'grid', day, slot: Math.floor(from / SLOT_MIN), offsetMin: from % SLOT_MIN }
}

/** How many slots a duration covers (at least one, rounded up). */
export function spanFor(durationMinutes: number): number {
  return Math.max(1, Math.ceil(durationMinutes / SLOT_MIN))
}

/** The instant of a day column and slot (for a drop or "Move to…"). */
export function instantForSlot(monday: string, day: number, slot: number): Date {
  const d = ymdOf(weekDays(monday)[day]!)
  const m = GRID_START_MIN + slot * SLOT_MIN
  return instantAt(d, Math.floor(m / 60), m % 60, GRID_TZ)
}

/** "08:00" … "16:30": the slot labels. */
export function slotLabel(slot: number): string {
  const m = GRID_START_MIN + slot * SLOT_MIN
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

export interface LaneInput {
  id: string
  day: number
  start: number
  span: number
}

/**
 * Overlapping items in a day share the column: each gets a lane and the number of lanes in its overlap group.
 * Greedy by start, then by longer first; a group closes when nothing overlaps it any more.
 */
export function assignLanes(
  items: readonly LaneInput[]
): Map<string, { lane: number; lanes: number }> {
  const out = new Map<string, { lane: number; lanes: number }>()
  for (let day = 0; day < DAYS; day++) {
    const list = items
      .filter((i) => i.day === day)
      .sort((a, b) => a.start - b.start || b.span - a.span || a.id.localeCompare(b.id))
    let group: Array<{ id: string; end: number; lane: number }> = []
    let groupEnd = -1
    const close = () => {
      const lanes = group.reduce((n, g) => Math.max(n, g.lane + 1), 0)
      for (const g of group) out.set(g.id, { lane: g.lane, lanes })
      group = []
    }
    for (const i of list) {
      if (i.start >= groupEnd && group.length) close()
      const busy = new Set(group.filter((g) => g.end > i.start).map((g) => g.lane))
      let lane = 0
      while (busy.has(lane)) lane++
      group.push({ id: i.id, end: i.start + i.span, lane })
      groupEnd = Math.max(groupEnd, i.start + i.span)
    }
    if (group.length) close()
  }
  return out
}

/** Today's column in the week, or -1. */
export function todayColumn(monday: string, now: Date): number {
  return weekDays(monday).indexOf(localDateKey(now, GRID_TZ))
}
