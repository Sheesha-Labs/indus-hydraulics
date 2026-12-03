import { Card } from '@indus/ops-ui/card'
import { Chip } from '@indus/ops-ui/status'
import type { SplitView as View } from '../../../server/orders/shipments'
import {
  ConsentButtons,
  KeepTogether,
  LineShipment,
  PolicyChoice,
  ProposeSplit,
  SendToClient,
} from './SplitControls'

/**
 * Board 72 · Split shipment (S25-T05, T2): the two scenarios (together, as planned; split, proposed), the lines and
 * their shipment, what the split changes in the documents, whether the documents allow it, who pays the extra
 * freight, and the client's consent.
 */
const day = (d: string | null) =>
  d
    ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      })
    : '—'
const usd = (n: number) => `USD ${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
const CONSENT: Record<string, string> = {
  pending: 'Split proposed · awaiting client',
  given: 'Client accepted',
  refused: 'Client declined',
  not_needed: 'Split planned',
}

export default function SplitView({ v, isOwner }: { v: View; isOwner: boolean }) {
  const s = v.scenarios.split
  const proposed = v.planned.length > 1
  const labels = proposed
    ? v.planned.map((p) => p.label)
    : (s?.shipments.map((x) => x.label) ?? ['A'])
  const later = v.planned.slice(1)
  const pending = v.planned.some((p) => p.consent === 'pending')
  const until = v.planned[0]?.mergeBackUntil ?? null
  const mergeClosed = !!until && until < v.today
  return (
    <div data-built="order-split" className="flex flex-col gap-4 px-6 py-5">
      <div className="flex flex-wrap items-center gap-3">
        <a
          href={`/orders/${v.ref}/freight`}
          className="io-focus rounded-io-tag text-io-ink-2 text-[12.5px] underline"
        >
          Freight quotes
        </a>
        {proposed ? (
          <Chip
            tone={pending ? 'warn' : 'n'}
            label={CONSENT[v.planned[0]!.consent] ?? 'Split planned'}
          />
        ) : null}
        <span className="flex-1" />
        {proposed ? (
          <>
            <KeepTogether
              orderRef={v.ref}
              disabledReason={mergeClosed ? `Merge-back closed on ${day(until)}` : null}
            />
            {pending ? <SendToClient orderRef={v.ref} /> : null}
          </>
        ) : s && v.allowed.verdict !== 'not_allowed' ? (
          <ProposeSplit orderRef={v.ref} />
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Card
          eyebrow="Ship together · As planned"
          pairs={[
            { label: 'Collect', value: day(v.scenarios.together.collect) },
            {
              label: 'Delivered',
              value: day(v.scenarios.together.delivered),
              ...(v.scenarios.together.lateDays
                ? { sub: `${v.scenarios.together.lateDays} days late`, emphasis: 'bad' as const }
                : {}),
            },
            { label: 'Freight', value: usd(v.scenarios.together.freightUsd) },
            { label: 'Documents', value: '1 set' },
          ]}
        />
        <Card
          eyebrow={s ? `Split in ${s.shipments.length} · Proposed` : 'Split'}
          {...(s
            ? {
                pairs: [
                  ...s.shipments.map((x) => ({
                    label: `Shipment ${x.label}`,
                    value: `collect ${day(x.collect)} · delivered ${day(x.delivered)}`,
                    sub: `${x.lineIds.length} line${x.lineIds.length === 1 ? '' : 's'}`,
                  })),
                  { label: 'Freight', value: usd(s.freightUsd), sub: `+${usd(s.deltaUsd)}` },
                  ...(s.marginDeltaPts !== null
                    ? [
                        {
                          label: 'Margin',
                          value: `${s.marginDeltaPts} pt`,
                          ...(v.marginAfterSplitPct !== null
                            ? { sub: `${v.marginAfterSplitPct.toFixed(1)}% after the split` }
                            : {}),
                        },
                      ]
                    : []),
                  { label: 'Documents', value: `${s.documents} sets` },
                ],
              }
            : { text: 'Nothing to split: every line arrives in time, or none does.' })}
        />
      </div>
      <section aria-label="Lines and shipments">
        <table className="bg-io-card border-io-line rounded-io-card w-full border-separate border-spacing-0 border text-[12.5px]">
          <thead>
            <tr className="text-io-ink-3 text-left text-[11px] tracking-wide uppercase">
              {['#', 'Line', 'Supplier', 'Qty', 'Ready', 'Shipment'].map((h) => (
                <th key={h} className="border-io-line border-b px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {v.lines.map((l) => (
              <tr key={l.id}>
                <td className="border-io-line border-b px-3 py-2 tabular-nums">{l.lineNo}</td>
                <td className="border-io-line border-b px-3 py-2">{l.description}</td>
                <td className="border-io-line border-b px-3 py-2">{l.supplier}</td>
                <td className="border-io-line border-b px-3 py-2 tabular-nums">{l.qty}</td>
                <td className="border-io-line border-b px-3 py-2 tabular-nums">
                  {day(l.readyDate)}
                </td>
                <td className="border-io-line border-b px-3 py-2">
                  {proposed ? (
                    <LineShipment
                      orderRef={v.ref}
                      orderLineId={l.id}
                      labels={labels}
                      value={l.shipment ?? 'A'}
                    />
                  ) : (
                    (s?.shipments.find((x) => x.lineIds.includes(l.id))?.label ?? 'A')
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="grid grid-cols-3 gap-3">
        {v.plan ? (
          <Card
            eyebrow="What the split changes"
            pairs={[
              { label: 'Inspection', value: v.plan.inspection },
              { label: 'Packing lists', value: v.plan.packingLists.join(', ') },
              { label: 'Delivery notes', value: v.plan.deliveryNotes.join(', ') },
              { label: 'Invoices', value: v.plan.invoices.join('; ') },
              { label: 'Supplier payments', value: v.plan.supplierPayments },
            ]}
          />
        ) : null}
        <Card
          eyebrow="Allowed?"
          pairs={v.allowed.rows.map((r) => ({ label: r.document, value: r.value, sub: r.reason }))}
          text={v.allowed.sentence}
        />
        {later.length ? (
          <Card eyebrow="Extra freight">
            <PolicyChoice
              orderRef={v.ref}
              shipments={later.map((p) => ({
                id: p.id,
                label: p.label,
                usd: p.extraUsd,
                policy: p.policy,
              }))}
              recommended={v.recommendedPolicy}
              isOwner={isOwner}
            />
          </Card>
        ) : null}
      </div>
      {pending ? (
        <Card eyebrow="The client’s answer">
          <ConsentButtons orderRef={v.ref} />
        </Card>
      ) : null}
      {until ? (
        <p className="text-io-ink-3 m-0 text-[12px]">
          Shipment B can be merged back until {day(until)}.
        </p>
      ) : null}
    </div>
  )
}
