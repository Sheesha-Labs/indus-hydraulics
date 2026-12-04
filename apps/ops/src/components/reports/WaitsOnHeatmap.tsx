import { ChartFigure, HEAT_CLASS, heatLevel } from '@indus/ops-ui/chart'
import { cn } from '@indus/ops-ui/lib/cn'

export interface WaitsOnHeatmapProps {
  /** Person columns then "Assistant" (the Total column is added here). */
  columns: readonly string[]
  rows: ReadonlyArray<{ key: string; label: string; values: readonly number[]; total: number }>
  totals: readonly number[]
  total: number
}

/** Label column, one column per person and the Assistant, then a plain Total column (static class literals). */
const GRID = [
  'grid-cols-[190px_repeat(1,minmax(0,1fr))_56px]',
  'grid-cols-[190px_repeat(2,minmax(0,1fr))_56px]',
  'grid-cols-[190px_repeat(3,minmax(0,1fr))_56px]',
  'grid-cols-[190px_repeat(4,minmax(0,1fr))_56px]',
] as const

/**
 * Board 53 "By who it waits on": counts by type and by who the work waits on, coloured on the kit's heat scale; a
 * zero prints "·". The Total column is plain; the Total row is coloured like the cells. Server-rendered, with the
 * same numbers in a visually hidden table.
 */
export default function WaitsOnHeatmap({ columns, rows, totals, total }: WaitsOnHeatmapProps) {
  const cols = columns.slice(0, GRID.length)
  const all = [...rows, { key: 'total', label: 'Total', values: totals, total }]
  return (
    <ChartFigure
      title="By who it waits on"
      table={{
        head: ['', ...cols, 'Total'],
        rows: all.map((r) => ({
          key: r.key,
          cells: [r.label, ...cols.map((_, i) => String(r.values[i] ?? 0)), String(r.total)],
        })),
      }}
    >
      <div
        aria-hidden="true"
        className={cn('grid gap-0.5 text-[12px]', GRID[Math.max(0, cols.length - 1)])}
      >
        <span />
        {cols.map((c, ci) => (
          <span key={`${ci}-${c}`} className="text-io-ink-3 py-1 text-center text-[11px]">
            {c}
          </span>
        ))}
        <span className="text-io-ink-3 py-1 text-center text-[11px]">Total</span>
        {all.map((r) => [
          <span
            key={`${r.key}-l`}
            className="grid h-[34px] [place-items:center_start] pl-0.5 text-[12.5px]"
          >
            {r.label}
          </span>,
          ...cols.map((c, i) => {
            const v = r.values[i] ?? 0
            const level = heatLevel(v)
            return (
              <span
                key={`${r.key}-${i}`}
                data-level={level}
                className={cn(
                  'rounded-io-3 grid h-[34px] place-items-center text-[11.5px]',
                  HEAT_CLASS[level]
                )}
              >
                {v === 0 ? '·' : v}
              </span>
            )
          }),
          <span
            key={`${r.key}-t`}
            className="grid h-[34px] place-items-center text-[12px] tabular-nums"
          >
            {r.total}
          </span>,
        ])}
      </div>
    </ChartFigure>
  )
}
