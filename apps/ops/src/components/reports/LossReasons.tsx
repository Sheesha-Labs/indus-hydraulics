import { BarList, type ChartTone } from '@indus/ops-ui/chart'
import type { ReactNode } from 'react'

const TONE: Record<string, ChartTone> = {
  price: 'bad',
  lead_time: 'warn',
  went_direct_to_oem: 'l',
  specification: 'navy',
  no_decision: 'n',
  cancelled: 'n',
  other: 'n',
}

/** Board 54 "Why we lost · n": lost reasons as bars, then the insight note. */
export default function LossReasons({
  reasons,
  note,
}: {
  reasons: ReadonlyArray<{ key: string; label: string; count: number }>
  note: ReactNode
}) {
  const total = reasons.reduce((s, r) => s + r.count, 0)
  return (
    <section className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4">
      <BarList
        bare
        title={`Why we lost · ${total}`}
        labelWidth={150}
        data={reasons.map((r) => ({
          key: r.key,
          label: r.label,
          value: r.count,
          display: String(r.count),
          tone: TONE[r.key] ?? 'n',
        }))}
      />
      {note}
    </section>
  )
}
