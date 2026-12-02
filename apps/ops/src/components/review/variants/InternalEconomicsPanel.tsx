import type { InternalEconomicsDTO } from '../../../data/send-quotation'

/**
 * Board 106's dashed card "Internal · never sent" (S17-T05): gross profit in the quotation currency and AED at the
 * snapshot rate, margin on sell, markup on cost, landed and sell totals, cash need, sources by supplier count and
 * the lines below the floor with who approved them. Rendered only for the Owner, or read-only for a Helper who may
 * see margins: it receives InternalEconomicsDTO from getInternalEconomics and nothing else.
 */
export default function InternalEconomicsPanel({ e }: { e: InternalEconomicsDTO }) {
  const rows: [string, string][] = [
    ['Gross profit', `${e.grossProfit} · ${e.grossProfitAed}`],
    ['Margin', e.marginPct],
    ['Markup', e.markupPct],
    ['Landed', e.landedAed],
    ['Sell', e.sellAed],
    ...(e.cashNeedAed ? ([['Cash need', e.cashNeedAed]] as [string, string][]) : []),
    ['Sources', e.sources],
  ]
  return (
    <section
      aria-label="Internal, never sent"
      data-part="internal-economics"
      className="border-io-stroke rounded-io-card bg-io-paper flex flex-col gap-2.5 border border-dashed px-4 py-3.5"
    >
      <h3 className="text-io-ink-3 m-0 text-[10.5px] font-medium tracking-[0.1em] uppercase">
        Internal · never sent
      </h3>
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[12.5px]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-io-ink-3">{k}</dt>
            <dd className="text-io-ink m-0 text-right tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {e.belowFloor.length ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[12px]">
          {e.belowFloor.map((b) => (
            <li key={b.lineNo} className="text-io-ink-2">
              Line {b.lineNo} at {b.marginPct}, approved {b.by}: {b.reason}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
