import { Card } from '@indus/ops-ui/card'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip } from '@indus/ops-ui/status'
import { X1Exception } from '@indus/ops-ui/templates'
import type { CollectionView } from '../../../server/orders/exceptions/collection'
import {
  CarrierForm,
  Collected,
  OpenCollection,
  ReadyEmail,
  ReceivingForm,
} from './CollectionControls'

/**
 * Board 195 · Ex-Dubai collection (S28-T01, X1): the receiving check (a short line: split or wait), the carrier
 * booking, the "ready for collection" email (sales@, no supplier names, no prices) and the collection recorded on
 * the signed copy.
 */
export default function CollectionException({ v }: { v: CollectionView }) {
  const s = v.shipment
  const short = v.receiving.filter((r) => r.short)
  const c = s?.carrier
  const booked = !!c?.carrierName
  return (
    <X1Exception
      header={<PageHeader crumb={`Orders / ${v.orderRef}`} title="Ex-Dubai collection" />}
      main={
        <div data-built="exception-collection" className="flex flex-col gap-4">
          {!v.isCollection ? (
            <Card text="This order is not EXW or FCA: the client does not collect it." />
          ) : null}
          {v.isCollection && !v.exceptionId && !s?.collectedAt ? (
            <Card
              eyebrow="Not open"
              text="Open the collection when the goods are at the warehouse."
            >
              <OpenCollection orderRef={v.orderRef} />
            </Card>
          ) : null}
          {s ? (
            <>
              <Card eyebrow={`Shipment ${s.label} · ${s.status.replace(/_/g, ' ')}`}>
                <ReceivingForm
                  orderRef={v.orderRef}
                  shipmentId={s.id}
                  rows={v.receiving}
                  disabled={!!s.collectedAt}
                />
                {short.length ? (
                  <p className="text-io-warn m-0 mt-2 text-[12.5px]">
                    ! {short.map((r) => `${r.short} short on line ${r.lineNo}`).join('; ')} · the
                    collection can be split or wait for the balance.
                  </p>
                ) : null}
              </Card>
              <Card
                eyebrow="Carrier"
                {...(booked
                  ? {
                      pairs: [
                        { label: 'Carrier', value: c?.carrierName ?? '—' },
                        {
                          label: 'Driver',
                          value: [c?.driverName, c?.driverPhone].filter(Boolean).join(' · ') || '—',
                        },
                        { label: 'Vehicle', value: c?.vehicleNo ?? '—' },
                        { label: 'Window', value: c?.collectionWindow ?? '—' },
                      ],
                    }
                  : { text: 'Carrier not booked yet.' })}
              >
                {!s.collectedAt ? <CarrierForm orderRef={v.orderRef} shipmentId={s.id} /> : null}
              </Card>
              <Card
                eyebrow="Collection"
                text={
                  s.collectedAt
                    ? `Collected ${new Date(s.collectedAt).toLocaleString('en-GB', { timeZone: 'Asia/Dubai' })}; the delivery note is locked.`
                    : s.podOnFile
                      ? 'The signed copy is on file. Record when it was collected.'
                      : 'Upload the signed collection copy on the Delivery tab, then record the collection here.'
                }
              >
                {!s.collectedAt && s.podOnFile ? (
                  <Collected orderRef={v.orderRef} shipmentId={s.id} />
                ) : null}
              </Card>
            </>
          ) : null}
        </div>
      }
      side={
        <div className="flex flex-col gap-3">
          <Card
            eyebrow="Ready for collection · to the client from sales@"
            text="The warehouse address, the window, pieces and weight. Checked · no supplier names, no prices."
          >
            {v.exceptionId && !s?.collectedAt ? (
              <ReadyEmail orderRef={v.orderRef} exceptionId={v.exceptionId} />
            ) : null}
          </Card>
          <Chip tone="n" label="Each drafted email waits in Review for a person" />
        </div>
      }
    />
  )
}
