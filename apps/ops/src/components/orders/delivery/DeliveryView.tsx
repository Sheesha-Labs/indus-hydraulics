import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import type { Route } from 'next'
import Link from 'next/link'
import type { DeliveryView as View } from '../../../server/orders/delivery'
import { Condition, GenerateDn, PodUpload, TrackingForm } from './DeliveryControls'

/**
 * Board 45 · Delivery and proof of delivery (S26-T02, T5): one section per shipment with the tracking timeline, the
 * delivery note, the signed copy and the condition; "Raise tax invoice" once delivered.
 */
const day = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Dubai',
  })
const DELIVERED = ['delivered', 'delivered_with_remarks', 'partially_delivered']
const STATUS_WORD: Record<string, string> = {
  planned: 'Planned',
  booked: 'Booked',
  ready_for_collection: 'Ready for collection',
  collected: 'Collected',
  in_transit: 'In transit',
  arrived: 'Arrived',
  customs_cleared: 'Customs cleared',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  delivered_with_remarks: 'Delivered with remarks',
  partially_delivered: 'Partly delivered',
}

export default function DeliveryView({ v }: { v: View }) {
  const firstDelivered = v.shipments.find((s) => DELIVERED.includes(s.status))
  return (
    <div data-built="order-delivery" className="flex flex-col gap-6 px-6 py-5">
      {v.shipments.map((s) => {
        const delivered = DELIVERED.includes(s.status)
        const at = s.pod?.signedAt ?? null
        const early =
          at && v.clientDate
            ? Math.round(
                (Date.parse(`${v.clientDate}T00:00:00Z`) -
                  Date.parse(at.slice(0, 10) + 'T00:00:00Z')) /
                  86_400_000
              )
            : null
        return (
          <section
            key={s.id}
            aria-label={`Shipment ${s.label}`}
            className="grid grid-cols-[minmax(0,1fr)_360px] gap-6"
          >
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <h3 className="m-0 text-[14px] font-semibold">Shipment {s.label}</h3>
                <Chip tone={delivered ? 'ok' : 'acc'} label={STATUS_WORD[s.status] ?? s.status} />
                {s.dn ? (
                  <span className="text-io-ink-2 text-[12.5px] tabular-nums">{s.dn.number}</span>
                ) : (
                  <GenerateDn orderRef={v.ref} shipmentId={s.id} />
                )}
              </div>
              <ol
                aria-label="Tracking"
                className="bg-io-card border-io-line rounded-io-card m-0 flex list-none flex-col border p-0 text-[12.5px]"
              >
                {s.events.map((e, n) => (
                  <li key={n} className="border-io-line border-b px-4 py-2 last:border-b-0">
                    <span className="font-medium">{e.kind.replace(/_/g, ' ')}</span>
                    <span className="text-io-ink-2"> · {day(e.at)}</span>
                    {e.location ? <span> · {e.location}</span> : null}
                    {e.text ? <span className="text-io-ink-2 block">{e.text}</span> : null}
                  </li>
                ))}
                {delivered && at ? (
                  <li className="px-4 py-2">
                    <span className="font-medium">delivered</span> · {day(at)}
                    {early !== null ? (
                      <span className="text-io-ink-2">
                        {' '}
                        ·{' '}
                        {early >= 0
                          ? `${early} days before the client date`
                          : `${-early} days after the client date`}
                      </span>
                    ) : null}
                  </li>
                ) : null}
                {!s.events.length && !delivered ? (
                  <li className="text-io-ink-2 px-4 py-2">
                    No tracking yet. Add events as the forwarder reports them.
                  </li>
                ) : null}
              </ol>
              {!delivered ? <TrackingForm orderRef={v.ref} shipmentId={s.id} /> : null}
            </div>
            <div className="flex flex-col gap-3">
              <Card
                eyebrow="Proof of delivery"
                {...(s.pod
                  ? {
                      pairs: [
                        { label: 'Received by', value: s.pod.receivedBy ?? '—' },
                        { label: 'Signed', value: s.pod.signedAt ? day(s.pod.signedAt) : '—' },
                        { label: 'Stamp', value: s.pod.stamp ? 'Yes' : 'No' },
                        { label: 'Photos', value: String(s.pod.photos) },
                      ],
                    }
                  : { text: 'Delivery closes when the signed copy is uploaded.' })}
              >
                {!delivered ? <PodUpload orderRef={v.ref} shipmentId={s.id} /> : null}
              </Card>
              {s.pod && !delivered ? (
                <Card eyebrow="Condition">
                  <Condition orderRef={v.ref} shipmentId={s.id} lines={s.lines} />
                </Card>
              ) : null}
              {s.condition === 'accepted_with_remarks' ? (
                <Link
                  href={`/orders/${v.ref}/exceptions/claim` as Route}
                  className="io-focus rounded-io-tag text-io-accent text-[12.5px] font-medium hover:underline"
                >
                  Open a claim for the remarks →
                </Link>
              ) : null}
            </div>
          </section>
        )
      })}
      {firstDelivered ? (
        <p className="m-0 text-[12.5px]">
          <a
            href={`/orders/${v.ref}/invoices?shipment=${firstDelivered.id}`}
            className="io-focus rounded-io-tag font-medium underline"
          >
            Raise tax invoice
          </a>
        </p>
      ) : null}
    </div>
  )
}
