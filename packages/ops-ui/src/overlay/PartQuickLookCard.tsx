import type { ReactNode } from 'react'

/**
 * Overlay kit · Part Quick look card (S29-T03, board 164): what a part number on any screen tells at a glance. Rows
 * "Last supplier price", "Last Indus price", "Asked"; the equivalents line; loading and unknown ("First time this
 * part is asked") states. Shared (no state): the Popover around it opens and closes it.
 */
export interface PartQuickLookData {
  partNo: string
  brand: string
  lastSupplier: { priceText: string; supplierShort: string | null; date: string } | null
  lastIndus: { priceText: string; date: string } | null
  asked: { count12m: number; clients12m: number }
  equivalents: string[]
}

export interface PartQuickLookCardProps {
  state: 'loading' | 'unknown' | 'ready' | 'error'
  data?: PartQuickLookData | null
  /** The "Open part →" link, drawn by the caller (a typed route). */
  open?: ReactNode
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-2 py-1 text-[12.5px]">
      <dt className="text-io-ink-3">{label}</dt>
      <dd className="text-io-ink m-0 tabular-nums">{value}</dd>
    </div>
  )
}

export default function PartQuickLookCard({ state, data, open }: PartQuickLookCardProps) {
  if (state === 'loading')
    return (
      <p
        data-part="part-quick-look"
        data-state="loading"
        className="text-io-ink-3 m-0 text-[12.5px]"
      >
        Loading…
      </p>
    )
  if (state === 'error')
    return (
      <p data-part="part-quick-look" data-state="error" className="text-io-ink-2 m-0 text-[12.5px]">
        The part could not be read. Try again in a moment.
      </p>
    )
  if (state === 'unknown' || !data)
    return (
      <p
        data-part="part-quick-look"
        data-state="unknown"
        className="text-io-ink-2 m-0 text-[12.5px]"
      >
        First time this part is asked.
      </p>
    )
  return (
    <div data-part="part-quick-look" data-state="ready" className="flex flex-col gap-1">
      <dl className="m-0">
        <Row
          label="Last supplier price"
          value={
            data.lastSupplier
              ? [
                  data.lastSupplier.priceText,
                  data.lastSupplier.supplierShort,
                  data.lastSupplier.date,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : '—'
          }
        />
        <Row
          label="Last Indus price"
          value={data.lastIndus ? `${data.lastIndus.priceText} · ${data.lastIndus.date}` : '—'}
        />
        <Row
          label="Asked"
          value={`${data.asked.count12m} in 12 months · ${data.asked.clients12m} client${data.asked.clients12m === 1 ? '' : 's'}`}
        />
      </dl>
      {data.equivalents.length ? (
        <p className="text-io-ink-2 m-0 text-[12px]">Equivalents: {data.equivalents.join(', ')}</p>
      ) : null}
      {open ? <div className="mt-1 text-[12.5px]">{open}</div> : null}
    </div>
  )
}
