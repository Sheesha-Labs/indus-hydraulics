import type { CardEmail } from '../../../data/proposal-mapper'

/**
 * Board 108 · inside the relay card: what each supplier asked (internal, never sent) beside how the client sees it.
 */
export default function RelayTable({ relay }: { relay: NonNullable<CardEmail['relay']> }) {
  return (
    <div data-part="relay-table" className="flex flex-col gap-1">
      <div className="text-io-ink-3 grid grid-cols-[28px_minmax(0,1fr)_minmax(0,1fr)] gap-3 px-3 text-[10.5px] font-medium tracking-[0.06em] uppercase">
        <span />
        <span>Supplier asked · internal</span>
        <span>As the client sees it</span>
      </div>
      <ol className="rounded-io-card border-io-line m-0 list-none overflow-hidden border p-0">
        {relay.rows.map((r) => (
          <li
            key={r.n}
            className="border-io-line grid grid-cols-[28px_minmax(0,1fr)_minmax(0,1fr)] gap-3 border-b px-3 py-3 text-[13px] last:border-b-0"
          >
            <span className="text-io-ink-3 tabular-nums">{r.n}</span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-io-ink-3 text-[12px]">
                {r.supplier}
                {r.lineNo ? ` · line ${r.lineNo}` : ''} · {r.rfqRef}
              </span>
              <span className="text-io-ink-2">“{r.asked}”</span>
            </span>
            <span className="text-io-ink">{r.client}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}
