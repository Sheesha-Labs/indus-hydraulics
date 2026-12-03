import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import type { Tone } from '@indus/ops-ui/types'
import type { DocumentsView as View } from '../../../server/orders/shipping-docs'
import { BuildPack, GeneratePl, NotApplicable, RequestDoc } from './DocumentsControls'

/**
 * Board 44 · Shipping documents (S26-T01, T5): header count, the checklist grouped From suppliers / Freight / Issued
 * by Indus with a status chip and the row action, the packing lists per shipment, the client pack and its policy.
 */
const GROUP: Array<{ issuer: string; title: string }> = [
  { issuer: 'supplier', title: 'From suppliers' },
  { issuer: 'freight', title: 'Freight' },
  { issuer: 'indus', title: 'Issued by Indus' },
]
const STATUS: Record<string, { tone: Tone; label: string }> = {
  awaited: { tone: 'warn', label: 'Awaited' },
  requested: { tone: 'acc', label: 'Requested' },
  received: { tone: 'ok', label: 'Received' },
  generated: { tone: 'ok', label: 'Generated' },
  not_applicable: { tone: 'n', label: 'Not applicable' },
}
const word = (k: string) =>
  k
    .replace(/^supplier_/, '')
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase())

export default function DocumentsView({ v, isOwner }: { v: View; isOwner: boolean }) {
  const waiting = v.rows.filter(
    (r) => r.issuer !== 'indus' && ['awaited', 'requested'].includes(r.status)
  ).length
  return (
    <div data-built="order-documents" className="flex flex-col gap-4 px-6 py-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="m-0 text-[15px] font-semibold tabular-nums">
          {v.progress.ready} of {v.progress.total} documents ready
        </h2>
        {waiting ? <Chip tone="warn" label={`Pack waiting on ${waiting}`} /> : null}
        <span className="flex-1" />
        <BuildPack orderRef={v.ref} isOwner={isOwner} built={!!v.pack} />
      </div>
      {GROUP.map((g) => {
        const rows = v.rows.filter((r) => r.issuer === g.issuer)
        if (!rows.length) return null
        return (
          <section key={g.issuer} aria-label={g.title} className="flex flex-col gap-2">
            <h3 className="m-0 text-[13px] font-semibold">{g.title}</h3>
            <table className="bg-io-card border-io-line rounded-io-card w-full border-separate border-spacing-0 border text-[12.5px]">
              <thead>
                <tr className="text-io-ink-3 text-left text-[11px] tracking-wide uppercase">
                  {['Document', 'From', 'Against', 'Status'].map((h) => (
                    <th key={h} className="border-io-line border-b px-3 py-2 font-medium">
                      {h}
                    </th>
                  ))}
                  <th aria-label="Action" className="border-io-line border-b px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="border-io-line border-b px-3 py-2">{word(r.kind)}</td>
                    <td className="border-io-line border-b px-3 py-2">{r.from}</td>
                    <td className="border-io-line border-b px-3 py-2">{r.against}</td>
                    <td className="border-io-line border-b px-3 py-2">
                      <Chip
                        tone={STATUS[r.status]?.tone ?? 'n'}
                        label={STATUS[r.status]?.label ?? r.status}
                      />
                    </td>
                    <td className="border-io-line border-b px-3 py-2 text-right">
                      <span className="inline-flex gap-1">
                        {r.issuer !== 'indus' && ['awaited', 'requested'].includes(r.status) ? (
                          <RequestDoc
                            orderRef={v.ref}
                            requirementId={r.id}
                            again={r.status === 'requested'}
                          />
                        ) : null}
                        {r.kind === 'packing_list' && r.status === 'awaited'
                          ? v.shipments.map((s) => (
                              <GeneratePl
                                key={s.id}
                                orderRef={v.ref}
                                shipmentId={s.id}
                                label={v.shipments.length > 1 ? s.label : null}
                              />
                            ))
                          : null}
                        {r.documentIds[0] ? (
                          <a
                            href={`/documents/${r.documentIds[0]}`}
                            className="io-focus rounded-io-tag text-io-ink-2 px-1 underline"
                          >
                            View
                          </a>
                        ) : null}
                        {r.status !== 'received' && r.status !== 'generated' ? (
                          <NotApplicable
                            orderRef={v.ref}
                            requirementId={r.id}
                            on={r.status === 'not_applicable'}
                          />
                        ) : null}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )
      })}
      {!v.shipments.length ? (
        <p className="text-io-ink-2 m-0 text-[12.5px]">
          No shipment yet: book the freight first to generate the packing list.
        </p>
      ) : null}
      <Card
        eyebrow="Client pack"
        {...(v.pack ? { pairs: [{ label: 'Built', value: v.pack.number ?? 'Client pack' }] } : {})}
        text={`Supplier names are removed from documents sent to the client. ${v.policy}`}
      />
    </div>
  )
}
