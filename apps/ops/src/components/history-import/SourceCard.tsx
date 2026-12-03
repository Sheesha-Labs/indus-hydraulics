import type { ReactNode } from 'react'
import { Toggle } from '@indus/ops-ui/controls'

/**
 * One source on board 116: the name with its switch, a grey box of label/value rows, a footnote. A source that cannot
 * be read (mailbox disconnected, Zoho not connected) says so and links to the place that fixes it.
 */
export interface SourceRow {
  label: string
  value: ReactNode
}

export default function SourceCard({
  title,
  on,
  onChange,
  rows,
  foot,
  disabled,
  children,
}: {
  title: string
  on: boolean
  onChange: (v: boolean) => void
  rows: SourceRow[]
  foot?: ReactNode
  disabled?: boolean
  children?: ReactNode
}) {
  return (
    <section
      aria-label={title}
      className="border-io-line bg-io-card rounded-io-card flex flex-col gap-3 border px-4 py-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-io-ink m-0 text-[14px] font-medium">{title}</h2>
        <Toggle
          checked={on}
          onCheckedChange={onChange}
          disabled={disabled ?? false}
          aria-label={`Import ${title}`}
        />
      </div>
      <dl className="bg-io-fill rounded-io-ctl m-0 flex flex-col gap-2.5 px-3 py-3 text-[12px]">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-3">
            <dt className="text-io-ink">{r.label}</dt>
            <dd className="m-0 text-right tabular-nums">{r.value}</dd>
          </div>
        ))}
        {children}
      </dl>
      {foot ? <p className="text-io-ink-2 m-0 text-[12px]">{foot}</p> : null}
    </section>
  )
}
