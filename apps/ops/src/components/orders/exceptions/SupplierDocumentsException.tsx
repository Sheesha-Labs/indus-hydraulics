import { Card, List } from '@indus/ops-ui/card'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip } from '@indus/ops-ui/status'
import { X1Exception } from '@indus/ops-ui/templates'
import type { Tone } from '@indus/ops-ui/types'
import Link from 'next/link'
import type { SupplierDocumentsView } from '../../../server/orders/exceptions/supplier-documents'
import ExceptionEmailCard from './ExceptionEmailCard'
import { InvoiceForm, MismatchOptions, PackingListForm } from './SupplierDocumentsControls'

/**
 * Board 200 · Supplier documents after dispatch (S28-T06, X1; no header primary, the decision is inline). Each
 * supplier PO with its invoice state; the documents arrived for the chosen PO (invoice, packing list against the
 * booking, certificates against the plan); a mismatch card with the two ways out (query, payment held; or the
 * Owner accepts the surcharge). States: awaited, certificates missing, packing list weight differs.
 */
const INVOICE: Record<
  SupplierDocumentsView['pos'][number]['invoice'],
  { tone: Tone; label: string }
> = {
  matched: { tone: 'ok', label: '✓ Matched' },
  mismatch: { tone: 'bad', label: 'Mismatch' },
  awaited: { tone: 'n', label: 'Awaited' },
  received: { tone: 'warn', label: 'Received' },
}
const amount = (v: string | null) =>
  v == null ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })

export default function SupplierDocumentsException({
  v,
  isOwner,
}: {
  v: SupplierDocumentsView
  isOwner: boolean
}) {
  const inv = v.invoice
  const short = v.po?.supplierName.split(/\s+/)[0] ?? 'the supplier'
  const query = v.emails.find((e) => e.purpose === 'invoice_query') ?? null
  const mismatch = inv?.status === 'mismatch' && v.exceptionId
  const certsShort = v.certificates.required > v.certificates.received
  return (
    <X1Exception
      header={<PageHeader crumb={`Orders / ${v.orderRef}`} title="Supplier documents" />}
      main={
        <div data-built="exception-supplier-documents" className="flex flex-col gap-4">
          {v.pos.length ? (
            <section className="border-io-line rounded-io-card bg-io-card overflow-hidden border">
              <table className="w-full border-separate border-spacing-0 text-[12.5px]">
                <thead>
                  <tr className="text-io-ink-3 text-left text-[11px] tracking-wide uppercase">
                    <th className="border-io-line border-b px-4 py-2.5 font-medium">Supplier PO</th>
                    <th className="border-io-line border-b px-4 py-2.5 font-medium">
                      Supplier invoice
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {v.pos.map((p) => (
                    <tr key={p.id} data-state={p.id === v.po?.id ? 'on' : 'off'}>
                      <td className="border-io-line border-b px-4 py-2.5">
                        <Link
                          href={`/orders/${v.orderRef}/exceptions/supplier-documents?po=${p.id}`}
                          className="io-focus text-io-ink hover:underline"
                        >
                          {p.number ?? 'PO'} · {p.supplierName}
                        </Link>
                      </td>
                      <td className="border-io-line border-b px-4 py-2.5">
                        <Chip tone={INVOICE[p.invoice].tone} label={INVOICE[p.invoice].label} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : (
            <Card
              eyebrow="Nothing yet"
              text="No supplier PO on this order has gone to a supplier."
            />
          )}
          {v.po ? (
            <Card eyebrow={`Arrived · purchase@ · ${v.po.number ?? 'PO'}`}>
              <List
                items={[
                  {
                    key: 'invoice',
                    mark: inv ? (inv.status === 'mismatch' ? 'bad' : 'ok') : 'todo',
                    title: inv
                      ? `Commercial invoice ${inv.number ?? ''}`
                      : 'Commercial invoice · awaited',
                    sub: inv
                      ? inv.status === 'mismatch'
                        ? (inv.mismatchNote ?? 'Does not match the PO')
                        : `Matched to ${v.po.number ?? 'the PO'}`
                      : 'Not received yet',
                  },
                  {
                    key: 'packing',
                    mark: v.packing
                      ? v.packing.deltaPct != null && v.packing.deltaPct > 5
                        ? 'warn'
                        : 'ok'
                      : 'todo',
                    title: v.packing
                      ? `Packing list ${v.packing.number ?? ''}`
                      : 'Packing list · awaited',
                    sub: v.packing
                      ? `${amount(v.packing.grossKg)} kg${
                          v.packing.bookedKg
                            ? ` · booked ${amount(v.packing.bookedKg)} kg${
                                v.packing.deltaPct != null && v.packing.deltaPct > 5
                                  ? ` · ${v.packing.deltaPct}% apart, tell the forwarder`
                                  : ''
                              }`
                            : ''
                        }`
                      : 'Not received yet',
                  },
                  {
                    key: 'certs',
                    mark: certsShort ? 'warn' : v.certificates.received ? 'ok' : 'todo',
                    title: `Certificates · ${v.certificates.received}`,
                    sub: v.certificates.required
                      ? `${v.certificates.received} of ${v.certificates.required} the plan asks for`
                      : 'None required by the plan',
                  },
                ]}
              />
              <div className="mt-3 flex flex-col gap-2">
                <InvoiceForm
                  orderRef={v.orderRef}
                  supplierPoId={v.po.id}
                  currency={v.po.currency}
                />
                <PackingListForm orderRef={v.orderRef} supplierPoId={v.po.id} />
              </div>
            </Card>
          ) : null}
        </div>
      }
      side={
        mismatch && inv ? (
          <div className="flex flex-col gap-3">
            <Card eyebrow="Mismatch before payment">
              <p className="m-0 text-[13px]">
                Invoice {inv.currency} {amount(inv.amount)} · {inv.mismatchNote}
              </p>
              <p className="text-io-ink-3 m-0 mt-1 text-[12px]">
                Every payment on this PO is held until it is queried away or accepted.
              </p>
              <div className="mt-3">
                <MismatchOptions
                  orderRef={v.orderRef}
                  exceptionId={v.exceptionId!}
                  supplierShort={short}
                  isOwner={isOwner}
                  acceptSub={
                    v.marginsMasked
                      ? 'Margin hidden'
                      : `Adds ${inv.currency} ${amount(inv.mismatchAmount)} to the cost; see Profit`
                  }
                />
              </div>
            </Card>
            <ExceptionEmailCard
              eyebrow={`To ${short} · invoice query`}
              to={v.po?.contactName ?? v.po?.contactEmail ?? null}
              mailbox="purchase"
              body={query?.body ?? null}
              state={query?.state ?? null}
            />
          </div>
        ) : (
          <Card
            eyebrow="Before payment"
            text={
              inv?.status === 'matched' || inv?.status === 'accepted'
                ? 'The invoice matches the PO: payment may go ahead once its other checks pass.'
                : 'The invoice is matched to the PO before any payment.'
            }
          />
        )
      }
    />
  )
}
