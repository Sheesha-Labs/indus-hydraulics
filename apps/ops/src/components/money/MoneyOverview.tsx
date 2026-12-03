import { Card } from '@indus/ops-ui/card'
import { PageHeader } from '@indus/ops-ui/shell'
import { T8Today } from '@indus/ops-ui/templates'
import type { MoneyOverview as View } from '../../data/money/overview'

/**
 * Board 202 · Money overview (S27-T02, T8): totals strip, receivables ageing in AED, the next four weeks in and out,
 * supplier payments waiting, and exposure per order. The ledger is Zoho Books; no bank balance is shown.
 */
const aed = (v: string) => `AED ${Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`
const BUCKETS = [
  ['current', 'Current'],
  ['1_30', '1–30'],
  ['31_60', '31–60'],
  ['61_90', '61–90'],
  ['90_plus', '90+'],
] as const

export default function MoneyOverview({ v }: { v: View }) {
  return (
    <T8Today
      variant="dashboard"
      header={<PageHeader crumb="Work" title="Money" />}
      kpis={
        <>
          <Card eyebrow="Receivables" title={aed(v.receivablesAed)} />
          <Card
            eyebrow="Overdue"
            title={aed(v.overdueAed)}
            text={`${v.overdueCount} invoice${v.overdueCount === 1 ? '' : 's'}`}
          />
          <Card eyebrow="Cash in next 7 days" title={aed(v.cashIn7d)} />
          <Card eyebrow="Credit holds" title={String(v.creditHolds)} />
          <Card eyebrow="Supplier payments due in 14 days" title={aed(v.payablesDue14d)} />
        </>
      }
    >
      <section
        data-built="money-overview"
        aria-label="Receivables ageing in AED"
        className="flex flex-col gap-2"
      >
        <p className="text-io-ink-3 m-0 text-[12px]">
          Ledger: Zoho Books
          {v.lastSyncAt
            ? ` · synced ${new Date(v.lastSyncAt).toLocaleString('en-GB', { timeZone: 'Asia/Dubai' })}`
            : ''}{' '}
          · no bank feed
        </p>
        <table className="bg-io-card border-io-line rounded-io-card w-full border-separate border-spacing-0 border text-[12.5px]">
          <thead>
            <tr className="text-io-ink-3 text-left text-[11px] tracking-wide uppercase">
              <th className="border-io-line border-b px-3 py-2 font-medium">Client</th>
              {BUCKETS.map(([, w]) => (
                <th key={w} className="border-io-line border-b px-3 py-2 text-right font-medium">
                  {w}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {v.ageing.map((r) => (
              <tr key={r.clientId}>
                <td className="border-io-line border-b px-3 py-2">{r.clientName}</td>
                {BUCKETS.map(([k]) => (
                  <td
                    key={k}
                    className={`border-io-line border-b px-3 py-2 text-right tabular-nums ${k !== 'current' && Number(r.buckets[k]) > 0 ? 'text-io-bad' : ''}`}
                  >
                    {Number(r.buckets[k])
                      ? Number(r.buckets[k]).toLocaleString('en-US', { maximumFractionDigits: 0 })
                      : '—'}
                  </td>
                ))}
              </tr>
            ))}
            {!v.ageing.length ? (
              <tr>
                <td colSpan={6} className="text-io-ink-2 px-3 py-3">
                  Nothing owed.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
      <Card
        eyebrow="Next four weeks · in and out (AED)"
        pairs={v.forecast.map((w) => ({
          label: `Wk ${w.week} · ${w.from}`,
          value: `in ${aed(w.in)} · out ${aed(w.out)}`,
        }))}
      />
      <Card
        eyebrow="Supplier payments"
        items={v.payables
          .slice(0, 12)
          .map((p) => ({
            key: p.id,
            title: `${p.supplier.split(/\s+/)[0]} · ${p.kind}`,
            sub: p.status.replace(/_/g, ' '),
            right: {
              label: `${p.currency} ${Number(p.amount).toLocaleString('en-US')}`,
              href: `/money/payments/${p.id}`,
            },
          }))}
        text={v.payables.length ? undefined : 'No supplier payments waiting.'}
      />
      <Card
        eyebrow="Exposure per order"
        items={v.exposure
          .slice(0, 12)
          .map((e) => ({
            key: e.ref,
            title: e.ref,
            sub: e.stage,
            right: `in ${e.currency} ${Number(e.receivable).toLocaleString('en-US')} · out ${Number(e.payable).toLocaleString('en-US')}`,
          }))}
        text={v.exposure.length ? undefined : 'No open exposure.'}
      />
    </T8Today>
  )
}
