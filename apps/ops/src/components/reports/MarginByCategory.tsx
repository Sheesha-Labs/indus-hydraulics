import { Chip } from '@indus/ops-ui/status'
import type { ReactNode } from 'react'

/** Board 55 "Margin by category · quoted": Σ GP ÷ Σ sell per trade, toned against the floor and the default. */
export default function MarginByCategory({
  rows,
  floorPct,
  defaultPct,
  note,
}: {
  rows: ReadonlyArray<{ key: string; name: string; marginPct: number }>
  floorPct: number
  defaultPct: number
  note: ReactNode
}) {
  return (
    <section className="rounded-io-card border-io-line bg-io-card flex flex-col gap-2 border px-[18px] py-4">
      <span className="io-eyebrow">Margin by category · quoted</span>
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map((r) => (
          <li
            key={r.key}
            className="border-io-line flex items-center justify-between border-b py-3 text-[12.5px]"
          >
            <span>{r.name}</span>
            <Chip
              tone={r.marginPct < floorPct ? 'bad' : r.marginPct < defaultPct ? 'warn' : 'ok'}
              label={`${r.marginPct.toFixed(1)}%`}
            />
          </li>
        ))}
      </ul>
      {note}
    </section>
  )
}
