import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import type { ProfitView as View } from '../../../server/orders/profit'
import { BookCost, CloseOrder } from './ProfitControls'

/**
 * Board 73 · Order profit (S26-T04, T2): five figures, estimate against actual per cost kind (variance in brackets
 * when it costs more), the close checklist, the carry-cost note and the close rule.
 */
const aed = (v: string) =>
  `AED ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
const variance = (v: string | null) =>
  v === null ? '—' : Number(v) > 0 ? `(${aed(v)})` : Number(v) < 0 ? aed(String(-Number(v))) : '0'

export default function ProfitView({ v, isOwner }: { v: View; isOwner: boolean }) {
  const p = v.profit
  const blocked = v.checklist.rows.filter((r) => !r.done).map((r) => r.label)
  return (
    <div data-built="order-profit" className="flex flex-col gap-4 px-6 py-5">
      <div className="flex flex-wrap items-center gap-3">
        <Chip
          tone={v.final ? 'ok' : 'warn'}
          label={
            v.final ? 'Final' : `Provisional${v.balanceDue ? ` · balance due ${v.balanceDue}` : ''}`
          }
        />
        <span className="flex-1" />
        {isOwner ? (
          <CloseOrder
            orderRef={v.ref}
            blocked={
              v.final ? 'Already closed' : blocked.length ? `Not yet: ${blocked.join(', ')}` : null
            }
          />
        ) : null}
      </div>
      <div className="grid grid-cols-5 gap-3">
        <Card eyebrow="Revenue · excl. VAT" title={aed(v.revenue)} />
        <Card
          eyebrow="Landed cost"
          title={p ? aed(p.landed.actual) : '—'}
          text={p ? `est. ${aed(p.landed.estimate)}` : 'Masked'}
        />
        <Card
          eyebrow="Gross profit"
          title={p ? aed(p.grossProfit.actual) : '—'}
          text={p ? `est. ${aed(p.grossProfit.estimate)}` : 'Masked'}
        />
        <Card
          eyebrow="Margin · floor 12%"
          title={p?.marginPct.actual ? `${p.marginPct.actual}%` : '—'}
          text={
            p?.marginPct.estimate
              ? `est. ${p.marginPct.estimate}%${p.marginPct.deltaPts ? ` · ${p.marginPct.deltaPts} pt` : ''}`
              : 'Masked'
          }
        />
        <Card
          eyebrow="Cash position"
          title={aed(v.outstanding)}
          text={
            Number(v.outstanding) > 0 ? `until ${aed(v.outstanding)} is received` : 'Nothing owed'
          }
        />
      </div>
      {p ? (
        <section aria-label="Estimate against actual">
          <table className="bg-io-card border-io-line rounded-io-card w-full border-separate border-spacing-0 border text-[12.5px]">
            <thead>
              <tr className="text-io-ink-3 text-left text-[11px] tracking-wide uppercase">
                {['Cost', 'Estimate', 'Actual', 'Variance'].map((h) => (
                  <th key={h} className="border-io-line border-b px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {p.rows.map((r) => (
                <tr key={r.kind}>
                  <td className="border-io-line border-b px-3 py-2">{r.kind.replace('_', ' ')}</td>
                  <td className="border-io-line border-b px-3 py-2 tabular-nums">
                    {r.estimate ? aed(r.estimate) : 'Not estimated'}
                  </td>
                  <td className="border-io-line border-b px-3 py-2 tabular-nums">
                    {r.actual ? aed(r.actual) : 'Not booked'}
                  </td>
                  <td
                    className={`border-io-line border-b px-3 py-2 tabular-nums ${r.variance && Number(r.variance) > 0 ? 'text-io-bad' : ''}`}
                  >
                    {variance(r.variance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        <p className="text-io-ink-2 m-0 text-[12.5px]">
          {v.masked
            ? 'Costs and margins are visible to people who can see margins.'
            : 'No rate on file to value the order in AED yet.'}
        </p>
      )}
      <div className="grid grid-cols-3 gap-3">
        <Card
          eyebrow="Costs booked"
          items={v.checklist.rows.map((r, n) => ({
            key: String(n),
            title: r.label,
            right: r.done ? 'Done' : 'Open',
          }))}
        />
        {!v.masked && !v.final ? (
          <Card eyebrow="Book a cost">
            <BookCost orderRef={v.ref} />
          </Card>
        ) : null}
        <Card
          eyebrow="When it closes"
          text={`When the balance is paid the order closes, the margin is final and it feeds Win & loss and Pipeline & margin.${v.carryPerDay ? ` ${aed(v.outstanding)} at ${v.carryPct}% a year costs about AED ${v.carryPerDay} a day.` : ''}`}
        />
      </div>
    </div>
  )
}
