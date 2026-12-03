'use client'

import {
  assignLanes,
  GRID_START_MIN,
  SLOT_MIN,
  SLOTS,
  slotFor,
  slotLabel,
  spanFor,
  todayColumn,
  weekDays,
  wallTime,
} from '@indus/ops-core'
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { cn } from '../lib/cn'

export type WeekTone = 'task' | 'call' | 'inspection' | 'invoice' | 'freight' | 'review'

export interface WeekItem {
  id: string
  title: string
  sub?: string | null
  /** ISO instant. */
  at: string
  durationMinutes: number
  tone: WeekTone
  /** Task-backed and open: can be dragged or moved. */
  movable: boolean
  done?: boolean
  late?: boolean
  href: string
}

export interface WeekCalendarProps {
  /** The Monday of the week (YYYY-MM-DD, Dubai). */
  monday: string
  items: WeekItem[]
  /** ISO instant for "now" (the red rule and today's header); the page passes the server's clock. */
  now: string
  /** Columns to draw: 5 (week) or the one day index (day view). */
  days?: 'week' | number
  onReschedule?: (id: string, day: number, slot: number) => void
  onOpen?: (item: WeekItem) => void
  className?: string
}

const ROW_PX = 32
const GRID_PX = SLOTS * ROW_PX

/** Fixed class lookups (Tailwind sees every literal): grid row start 1..18 and span 1..18. */
const ROW_START = [
  'row-start-1',
  'row-start-2',
  'row-start-3',
  'row-start-4',
  'row-start-5',
  'row-start-6',
  'row-start-7',
  'row-start-8',
  'row-start-9',
  'row-start-10',
  'row-start-11',
  'row-start-12',
  'row-start-13',
  'row-start-14',
  'row-start-15',
  'row-start-16',
  'row-start-17',
  'row-start-18',
] as const
const ROW_SPAN = [
  'row-span-1',
  'row-span-2',
  'row-span-3',
  'row-span-4',
  'row-span-5',
  'row-span-6',
  'row-span-7',
  'row-span-8',
  'row-span-9',
  'row-span-10',
  'row-span-11',
  'row-span-12',
  'row-span-13',
  'row-span-14',
  'row-span-15',
  'row-span-16',
  'row-span-17',
  'row-span-18',
] as const
const LANE_COLS = ['grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4'] as const
const LANE_START = ['col-start-1', 'col-start-2', 'col-start-3', 'col-start-4'] as const

const TONE: Record<WeekTone, string> = {
  task: 'bg-io-accent-tint border-io-accent-line text-io-ink',
  call: 'bg-io-warn-tint border-io-warn text-io-ink',
  inspection: 'bg-io-fill border-io-line-2 text-io-ink',
  invoice: 'bg-io-ok-tint border-io-ok text-io-ink',
  freight: 'bg-io-fill-2 border-io-line-2 text-io-ink',
  review: 'bg-io-accent-faint border-io-accent-line text-io-ink-2',
}

const DAY_NAME = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']

/**
 * Timeline kit `WeekCalendar` (board 56): a time gutter 08:00–17:00 in 30-minute rows and five day columns of the
 * Dubai working week (or one, for the day view). Blocks are buttons with the title and the record ref; overlapping
 * blocks share the column. Open tasks can be dragged to another slot (snapping to 30 minutes) or moved with "Move
 * to…" from the keyboard; derived events are read-only. The current time is a 1.5px bad-solid rule (SVG).
 */
export default function WeekCalendar({
  monday,
  items,
  now,
  days = 'week',
  onReschedule,
  onOpen,
  className,
}: WeekCalendarProps) {
  const dates = weekDays(monday)
  const cols = days === 'week' ? [0, 1, 2, 3, 4] : [days]
  const nowDate = useMemo(() => new Date(now), [now])
  const today = todayColumn(monday, nowDate)
  const [moving, setMoving] = useState<string | null>(null)
  const colRefs = useRef<Array<HTMLDivElement | null>>([])
  const drag = useRef<{ id: string; x: number; y: number } | null>(null)

  const placed = useMemo(() => {
    const grid: Array<WeekItem & { day: number; slot: number; span: number }> = []
    const strips: Array<WeekItem & { day: number; where: 'earlier' | 'later' }> = []
    for (const it of items) {
      const p = slotFor(new Date(it.at), monday)
      if (p.kind === 'grid')
        grid.push({
          ...it,
          day: p.day,
          slot: p.slot,
          span: Math.min(spanFor(it.durationMinutes), SLOTS - p.slot),
        })
      else if (p.kind === 'earlier' || p.kind === 'later')
        strips.push({ ...it, day: p.day, where: p.kind })
    }
    const lanes = assignLanes(
      grid.map((g) => ({ id: g.id, day: g.day, start: g.slot, span: g.span }))
    )
    return { grid, strips, lanes }
  }, [items, monday])

  const nowY = (() => {
    const w = wallTime(nowDate, 'Asia/Dubai')
    const m = w.hour * 60 + w.minute - GRID_START_MIN
    if (m < 0 || m >= SLOTS * SLOT_MIN) return null
    // 5-minute resolution, inside the slot.
    return Math.round(((Math.floor(m / 5) * 5) / SLOT_MIN) * ROW_PX)
  })()

  const drop = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    drag.current = null
    if (!d || !onReschedule) return
    if (Math.abs(e.clientX - d.x) < 4 && Math.abs(e.clientY - d.y) < 4) return
    for (const c of cols) {
      const el = colRefs.current[c]
      if (!el) continue
      const r = el.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right) continue
      const slot = Math.max(0, Math.min(SLOTS - 1, Math.floor((e.clientY - r.top) / ROW_PX)))
      onReschedule(d.id, c, slot)
      return
    }
  }

  return (
    <div
      role="grid"
      aria-label={`Week of ${dates[0]}`}
      data-part="week-calendar"
      className={cn('border-io-line rounded-io-card bg-io-card overflow-hidden border', className)}
    >
      <div role="row" className="border-io-line flex border-b">
        <div role="columnheader" className="w-14 flex-none" aria-label="Time" />
        {cols.map((c) => (
          <div
            key={c}
            role="columnheader"
            aria-current={c === today ? 'date' : undefined}
            className={cn(
              'border-io-line flex-1 border-l px-2 py-2 text-[12px] font-medium',
              c === today ? 'text-io-accent' : 'text-io-ink-2'
            )}
          >
            {DAY_NAME[c]} {Number(dates[c]!.slice(8))}
          </div>
        ))}
      </div>
      {placed.strips.some((s) => s.where === 'earlier') ? (
        <Strip
          label="Earlier"
          items={placed.strips.filter((s) => s.where === 'earlier')}
          cols={cols}
          onOpen={onOpen}
        />
      ) : null}
      <div role="row" className="flex">
        <div role="rowheader" className="grid w-14 flex-none grid-rows-[repeat(18,32px)]">
          {Array.from({ length: SLOTS }, (_, s) => (
            <span key={s} className="text-io-ink-3 pr-2 text-right text-[11px] leading-none">
              {s % 2 === 0 ? slotLabel(s) : ''}
            </span>
          ))}
        </div>
        {cols.map((c) => {
          const inDay = placed.grid.filter((g) => g.day === c)
          const maxLanes = Math.min(
            4,
            inDay.reduce((n, g) => Math.max(n, placed.lanes.get(g.id)?.lanes ?? 1), 1)
          )
          return (
            <div
              key={c}
              role="gridcell"
              ref={(el) => {
                colRefs.current[c] = el
              }}
              data-day={c}
              className="border-io-line relative flex-1 border-l"
            >
              <div
                className={cn(
                  'grid grid-rows-[repeat(18,32px)] gap-x-1 px-1',
                  LANE_COLS[maxLanes - 1]
                )}
              >
                {inDay.map((g) => {
                  const lane = Math.min(3, placed.lanes.get(g.id)?.lane ?? 0)
                  return (
                    <div
                      key={g.id}
                      className={cn(
                        ROW_START[g.slot],
                        ROW_SPAN[g.span - 1],
                        LANE_START[lane],
                        'relative z-10 my-px min-w-0'
                      )}
                    >
                      <button
                        type="button"
                        data-movable={g.movable ? 'true' : undefined}
                        onClick={() => onOpen?.(g)}
                        onPointerDown={(e) => {
                          if (g.movable && onReschedule)
                            drag.current = { id: g.id, x: e.clientX, y: e.clientY }
                        }}
                        onPointerUp={drop}
                        className={cn(
                          'rounded-io-tag io-focus flex h-full w-full overflow-hidden border px-1.5 text-left',
                          // One 30-minute row holds one line (title · ref); longer blocks stack them.
                          g.span === 1 ? 'items-center gap-1' : 'flex-col py-1',
                          TONE[g.tone],
                          g.late && 'border-l-io-bad-solid border-l-2',
                          g.done && 'opacity-60',
                          g.movable && onReschedule ? 'cursor-grab' : 'cursor-pointer'
                        )}
                      >
                        <span
                          className={cn(
                            'min-w-0 truncate text-[12px] font-medium',
                            g.span === 1 && 'flex-none',
                            g.done && 'line-through'
                          )}
                        >
                          {g.title}
                        </span>
                        {g.sub ? (
                          <span className="text-io-ink-2 min-w-0 truncate text-[11px]">
                            {g.sub}
                          </span>
                        ) : null}
                      </button>
                      {g.movable && onReschedule ? (
                        <MoveTo
                          item={g}
                          open={moving === g.id}
                          onOpenChange={(o) => setMoving(o ? g.id : null)}
                          dates={dates}
                          onMove={(day, slot) => {
                            setMoving(null)
                            onReschedule(g.id, day, slot)
                          }}
                        />
                      ) : null}
                    </div>
                  )
                })}
              </div>
              {c === today && nowY !== null ? (
                <svg
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-20 h-full w-full"
                  viewBox={`0 0 100 ${GRID_PX}`}
                  preserveAspectRatio="none"
                >
                  <line
                    x1="0"
                    x2="100"
                    y1={nowY}
                    y2={nowY}
                    className="stroke-io-bad-solid"
                    strokeWidth="1.5"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              ) : null}
            </div>
          )
        })}
      </div>
      {placed.strips.some((s) => s.where === 'later') ? (
        <Strip
          label="Later"
          items={placed.strips.filter((s) => s.where === 'later')}
          cols={cols}
          onOpen={onOpen}
        />
      ) : null}
    </div>
  )
}

function Strip({
  label,
  items,
  cols,
  onOpen,
}: {
  label: string
  items: Array<WeekItem & { day: number }>
  cols: number[]
  onOpen?: ((item: WeekItem) => void) | undefined
}) {
  return (
    <div role="row" className="border-io-line bg-io-paper flex border-b">
      <div
        role="rowheader"
        className="text-io-ink-3 w-14 flex-none py-1 pr-2 text-right text-[11px]"
      >
        {label}
      </div>
      {cols.map((c) => (
        <div
          key={c}
          role="gridcell"
          className="border-io-line flex flex-1 flex-wrap gap-1 border-l p-1"
        >
          {items
            .filter((i) => i.day === c)
            .map((i) => (
              <button
                key={i.id}
                type="button"
                onClick={() => onOpen?.(i)}
                className={cn(
                  'rounded-io-tag io-focus truncate border px-1.5 text-[11px]',
                  TONE[i.tone]
                )}
              >
                {i.title}
              </button>
            ))}
        </div>
      ))}
    </div>
  )
}

/** The keyboard alternative to dragging: a small menu with a day and a time. */
function MoveTo({
  item,
  open,
  onOpenChange,
  dates,
  onMove,
}: {
  item: WeekItem & { day: number; slot: number }
  open: boolean
  onOpenChange: (open: boolean) => void
  dates: string[]
  onMove: (day: number, slot: number) => void
}) {
  const [day, setDay] = useState(item.day)
  const [slot, setSlot] = useState(item.slot)
  if (!open)
    return (
      <button
        type="button"
        aria-label={`Move ${item.title} to…`}
        onClick={() => onOpenChange(true)}
        className="io-focus rounded-io-tag focus:bg-io-card sr-only focus:not-sr-only focus:absolute focus:top-0 focus:right-0 focus:z-30 focus:px-1 focus:text-[11px]"
      >
        Move to…
      </button>
    )
  return (
    <div
      role="group"
      aria-label={`Move ${item.title}`}
      className="bg-io-card border-io-line rounded-io-card shadow-io-e2 absolute top-0 left-0 z-30 flex flex-col gap-1 border p-2 text-[12px]"
    >
      <label className="flex items-center gap-1">
        Day
        <select
          className="border-io-stroke rounded-io-ctl io-focus-field border px-1"
          value={day}
          onChange={(e) => setDay(Number(e.currentTarget.value))}
        >
          {dates.map((d, i) => (
            <option key={d} value={i}>
              {DAY_NAME[i]} {Number(d.slice(8))}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1">
        Time
        <select
          className="border-io-stroke rounded-io-ctl io-focus-field border px-1"
          value={slot}
          onChange={(e) => setSlot(Number(e.currentTarget.value))}
        >
          {Array.from({ length: SLOTS }, (_, s) => (
            <option key={s} value={s}>
              {slotLabel(s)}
            </option>
          ))}
        </select>
      </label>
      <span className="flex gap-1">
        <button
          type="button"
          className="io-focus rounded-io-tag text-io-accent"
          onClick={() => onMove(day, slot)}
        >
          Move
        </button>
        <button
          type="button"
          className="io-focus rounded-io-tag text-io-ink-3"
          onClick={() => onOpenChange(false)}
        >
          Cancel
        </button>
      </span>
    </div>
  )
}
