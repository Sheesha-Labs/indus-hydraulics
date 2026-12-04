import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import type { InvoicesView as View } from '../../../server/money/invoices'
import { CreditNoteForm, DiscardDraft, DraftInvoice, SendInvoice } from './InvoicesControls'

/**
 * Board 46 · Invoicing (S26-T03, T5): per delivered shipment the tax invoice draft (lines, VAT rows with the AED
 * amount, advance deducted, due date), the receivables of the order, and the Zoho gate for sending.
 */
const money = (ccy: string, v: string) =>
  `${ccy} ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export default function InvoicesView({ v, isOwner }: { v: View; isOwner: boolean }) {
  const toInvoice = v.shipments.filter((s) => s.delivered && !s.invoiced)
  return (
    <div
      data-built="order-invoices"
      className="grid grid-cols-[minmax(0,1fr)_340px] gap-6 px-6 py-5"
    >
      <div className="flex min-w-0 flex-col gap-4">
        {!v.gate.ok ? (
          <output className="bg-io-warn-tint border-io-line rounded-io-card block border px-4 py-2.5 text-[12.5px]">
            {v.gate.reason}. Drafts work; sending waits for{' '}
            {isOwner ? 'you to grant Zoho invoice access' : 'Krishan to grant Zoho invoice access'}.
          </output>
        ) : null}
        {v.drafts.map((d, n) => (
          <section
            key={d.id}
            aria-label={`Tax invoice draft${d.shipmentLabel ? ` · shipment ${d.shipmentLabel}` : ''}`}
            className="flex flex-col gap-2"
          >
            <div className="flex items-center gap-3">
              <h3 className="m-0 text-[14px] font-semibold">
                Tax invoice{d.shipmentLabel ? ` · shipment ${d.shipmentLabel}` : ''}
              </h3>
              <Chip tone="n" label="Draft" />
              <span className="flex-1" />
              <DiscardDraft orderRef={v.ref} invoiceId={d.id} />
              {isOwner ? (
                <SendInvoice
                  orderRef={v.ref}
                  invoiceId={d.id}
                  blocked={v.gate.reason}
                  primary={n === 0}
                />
              ) : null}
            </div>
            <table className="bg-io-card border-io-line rounded-io-card w-full border-separate border-spacing-0 border text-[12.5px]">
              <thead>
                <tr className="text-io-ink-3 text-left text-[11px] tracking-wide uppercase">
                  {['#', 'Description', 'Qty', 'Rate', 'Amount'].map((h) => (
                    <th key={h} className="border-io-line border-b px-3 py-2 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.lines.map((l) => (
                  <tr key={l.lineNo}>
                    <td className="border-io-line border-b px-3 py-2 tabular-nums">{l.lineNo}</td>
                    <td className="border-io-line border-b px-3 py-2">{l.description}</td>
                    <td className="border-io-line border-b px-3 py-2 tabular-nums">{l.qty}</td>
                    <td className="border-io-line border-b px-3 py-2 tabular-nums">{l.rate}</td>
                    <td className="border-io-line border-b px-3 py-2 text-right tabular-nums">
                      {l.amount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Card
              pairs={[
                ...d.rows.map((r) => ({ label: r.label, value: money(r.ccy, r.value) })),
                ...(Number(d.amounts.advanceDeducted) > 0
                  ? [
                      {
                        label: `Less advance received${d.piNumber ? ` ${d.piNumber}` : ''}`,
                        value: `(${money(d.currency, d.amounts.advanceDeducted)})`,
                      },
                    ]
                  : []),
                { label: 'Amount due', value: money(d.currency, d.amounts.amountDue) },
                { label: 'Due', value: d.dueAt ?? '—', sub: d.dueText },
                ...(d.fxRate
                  ? [
                      {
                        label: 'VAT in AED',
                        value: `at ${d.fxRate}`,
                        sub: `CBUAE rate of ${d.fxRateDate}`,
                      },
                    ]
                  : []),
                {
                  label: 'Against',
                  value:
                    d.dnNumber ??
                    (d.shipmentLabel ? `Shipment ${d.shipmentLabel}` : 'The whole order'),
                },
              ]}
            />
          </section>
        ))}
        {v.creditDrafts.map((c) => (
          <section
            key={c.id}
            aria-label={`Credit note against ${c.against}`}
            className="flex flex-col gap-2"
          >
            <div className="flex items-center gap-3">
              <h3 className="m-0 text-[14px] font-semibold">Credit note against {c.against}</h3>
              <Chip tone="n" label="Draft" />
              <span className="flex-1" />
              <DiscardDraft orderRef={v.ref} invoiceId={c.id} />
              {isOwner ? (
                <SendInvoice
                  orderRef={v.ref}
                  invoiceId={c.id}
                  blocked={v.gate.reason}
                  primary={false}
                  label="Send credit note"
                />
              ) : null}
            </div>
            <Card
              pairs={[
                { label: 'Credit incl. VAT', value: money(v.currency, c.amount) },
                { label: 'Reason', value: c.reason },
              ]}
            />
          </section>
        ))}
        {!v.drafts.length && !v.creditDrafts.length ? (
          <p className="text-io-ink-2 m-0 text-[12.5px]">
            No draft. Draft the tax invoice of a delivered shipment.
          </p>
        ) : null}
      </div>
      <aside aria-label="Receivables" className="flex flex-col gap-3">
        <Card eyebrow="Draft a tax invoice">
          {toInvoice.length ? (
            <div className="flex flex-col gap-2">
              {toInvoice.map((s) => (
                <DraftInvoice
                  key={s.id}
                  orderRef={v.ref}
                  shipmentId={s.id}
                  label={v.shipments.length > 1 ? `Shipment ${s.label}` : 'The order'}
                />
              ))}
            </div>
          ) : (
            <p className="text-io-ink-2 m-0 text-[12.5px]">
              A shipment is invoiced once it is delivered with its signed copy.
            </p>
          )}
        </Card>
        {isOwner && v.issued.length ? (
          <Card eyebrow="Credit note">
            <CreditNoteForm orderRef={v.ref} invoices={v.issued} />
          </Card>
        ) : null}
        <Card
          eyebrow="Receivables"
          items={v.receivables.map((r, n) => ({
            key: String(n),
            title: r.label,
            right: `${money(v.currency, r.amount)} · ${r.status}`,
          }))}
          text={`Outstanding on tax invoices ${money(v.currency, v.outstanding)}`}
        />
        <p className="text-io-ink-3 m-0 text-[11.5px]">
          Numbered from Zoho’s sequence · saved to the enquiry’s files on send.
        </p>
      </aside>
    </div>
  )
}
