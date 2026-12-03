import { Card } from '@indus/ops-ui/card'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip } from '@indus/ops-ui/status'
import { X1Exception } from '@indus/ops-ui/templates'
import type { ClaimView } from '../../../server/orders/exceptions/claims'
import {
  BackToBack,
  CloseClaim,
  DraftClaim,
  OpenFromRemark,
  PartyOutcome,
  PositionForm,
} from './ClaimControls'
import ExceptionEmailCard from './ExceptionEmailCard'

/**
 * Board 199 · Claims (S28-T05, X1). The claim (delivery note, line, the remark as written), Indus's position, the
 * back-to-back claims with their basis (the insurer disabled when the excess is at least the loss), the costs
 * (replacement, claimed, net if accepted) and the emails: to the forwarder, insurer or supplier from purchase@, and
 * the position letter to the client from sales@. States: rejected by the forwarder (offer the insurer), closed (net
 * cost written to profit).
 */
const money = (v: string | null) =>
  v == null ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })
const PARTY: Record<'forwarder' | 'insurer' | 'supplier', string> = {
  forwarder: 'Forwarder',
  insurer: 'Insurer',
  supplier: 'Supplier',
}

export default function ClaimException({ v }: { v: ClaimView }) {
  const c = v.claim
  const live = v.status === 'open' || v.status === 'decided'
  const forwarderRejected = v.parties.some((p) => p.kind === 'forwarder' && p.status === 'rejected')
  const chip = !c
    ? null
    : c.status === 'resolved'
      ? { tone: 'ok' as const, label: 'Closed' }
      : c.status === 'rejected'
        ? { tone: 'n' as const, label: 'Rejected' }
        : { tone: 'warn' as const, label: 'Open' }
  const email = (p: string) => v.emails.find((e) => e.purpose === p) ?? null
  const letter = email('client_position')
  const openParties = v.parties.filter((p) => p.id)
  return (
    <X1Exception
      header={
        <PageHeader
          crumb={`Orders / ${v.orderRef} · ${v.client.clientPo}`}
          title={
            c
              ? `Claim ${c.number ?? ''} · ${/short/i.test(c.description) ? 'shortage' : 'transit damage'}`
              : 'Claim'
          }
          {...(chip ? { chip } : {})}
        />
      }
      main={
        <div data-built="exception-claim" className="flex flex-col gap-4">
          {!v.exceptionId ? (
            v.remarks.length ? (
              v.remarks.map((r) => (
                <Card
                  key={`${r.shipmentId}:${r.orderLineId}:${r.kind}`}
                  eyebrow={`Shipment ${r.shipmentLabel} · ${r.kind}`}
                  text={`“${r.note}”${r.qty ? ` · ${r.qty}` : ''}`}
                >
                  <OpenFromRemark
                    orderRef={v.orderRef}
                    shipmentId={r.shipmentId}
                    orderLineId={r.orderLineId}
                    qty={r.qty}
                    note={r.note}
                  />
                </Card>
              ))
            ) : (
              <Card
                eyebrow="Nothing to claim"
                text="No delivery on this order was accepted with a damage or shortage remark."
              />
            )
          ) : null}
          {c ? (
            <Card
              eyebrow="Claim"
              pairs={[
                {
                  label: 'From delivery',
                  value: `Shipment ${c.shipmentLabel ?? '—'}${c.deliveredAt ? ` · ${c.deliveredAt}` : ''} · accepted with remarks`,
                },
                {
                  label: 'Line',
                  value: c.line
                    ? `Line ${c.line.lineNo} · ${c.line.description}${c.qty ? ` · ${c.qty}` : ''}`
                    : '—',
                },
                { label: 'Damage', value: `“${c.description}”` },
              ]}
            />
          ) : null}
          {c && v.exceptionId ? (
            <Card eyebrow="Indus position">
              <PositionForm
                orderRef={v.orderRef}
                exceptionId={v.exceptionId}
                decided={c.position}
              />
              {c.positionReason ? (
                <p className="text-io-ink-3 m-0 mt-2 text-[12px]">{c.positionReason}</p>
              ) : null}
            </Card>
          ) : null}
          {c && v.exceptionId ? (
            <Card eyebrow="Back-to-back">
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {v.parties.map((p) => (
                  <li
                    key={p.kind}
                    data-state={p.id ? 'on' : 'off'}
                    className="border-io-line rounded-io-card data-[state=on]:border-io-accent flex flex-col gap-1.5 border px-3 py-2.5 text-[13px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">
                        {PARTY[p.kind]}
                        {p.name ? ` · ${p.name}` : ''}
                      </span>
                      {p.status ? (
                        <Chip
                          tone={
                            p.status === 'resolved'
                              ? 'ok'
                              : p.status === 'rejected'
                                ? 'bad'
                                : 'warn'
                          }
                          label={`${p.status}${p.amount ? ` · ${p.currency} ${money(p.amount)}` : ''}`}
                        />
                      ) : null}
                    </div>
                    <span className="text-io-ink-3 text-[12.5px]">
                      {p.blocked ?? p.basis}
                      {p.kind === 'insurer' && forwarderRejected && !p.id
                        ? ' · the forwarder rejected: claim on the policy'
                        : ''}
                    </span>
                    {live && !p.id && !p.blocked ? (
                      <BackToBack
                        orderRef={v.orderRef}
                        exceptionId={v.exceptionId!}
                        kind={p.kind}
                        currency={c.replacement?.currency ?? 'AED'}
                      />
                    ) : null}
                    {live && p.id && p.status === 'open' ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <DraftClaim
                          orderRef={v.orderRef}
                          exceptionId={v.exceptionId!}
                          to={p.kind}
                          primary={false}
                          label={email(`claim:${p.kind}`) ? 'Redraft the claim' : 'Draft the claim'}
                        />
                        <PartyOutcome
                          orderRef={v.orderRef}
                          exceptionId={v.exceptionId!}
                          partyId={p.id}
                        />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          {c && live && c.position ? (
            <Card
              eyebrow="When it is settled"
              text="Close the claim once the position is carried out and every back-to-back claim has an outcome: the net cost goes to the deal's profit."
            >
              <CloseClaim orderRef={v.orderRef} exceptionId={v.exceptionId!} />
            </Card>
          ) : null}
        </div>
      }
      side={
        c && v.exceptionId ? (
          <div className="flex flex-col gap-3">
            <Card eyebrow="Cost">
              <dl className="border-io-line rounded-io-ctl m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border px-3.5 py-3 text-[12px] tabular-nums">
                <dt>Replacement cost</dt>
                <dd className="m-0 text-right">
                  {c.replacement ? `${c.replacement.currency} ${money(c.replacement.amount)}` : '—'}
                </dd>
                <dt>Claimed back</dt>
                <dd className="m-0 text-right">
                  {v.costs.claimedAed ? `AED ${money(v.costs.claimedAed)}` : '—'}
                </dd>
                <dt>{c.netCostAed != null ? 'Net cost (closed)' : 'Net if accepted'}</dt>
                <dd className="m-0 text-right">
                  AED {money(c.netCostAed ?? v.costs.netIfAcceptedAed)}
                </dd>
              </dl>
            </Card>
            {openParties.map((p) => {
              const d = email(`claim:${p.kind}`)
              return (
                <ExceptionEmailCard
                  key={p.kind}
                  eyebrow={`Claim to ${PARTY[p.kind].toLowerCase()}`}
                  to={d?.to[0] ?? p.name}
                  mailbox="purchase"
                  body={d?.body ?? null}
                  state={d?.state ?? null}
                />
              )
            })}
            <ExceptionEmailCard
              eyebrow="To client · position"
              to={v.client.contactName ?? v.client.contactEmail}
              mailbox="sales"
              body={letter?.body ?? null}
              state={letter?.state ?? null}
              empty="Drafted once the position is taken."
            >
              {live && c.position ? (
                <DraftClaim
                  orderRef={v.orderRef}
                  exceptionId={v.exceptionId}
                  to="client"
                  primary
                  label={letter ? 'Redraft' : 'Draft for review'}
                />
              ) : null}
            </ExceptionEmailCard>
            <Chip tone="n" label="Each drafted email waits in Review for a person" />
          </div>
        ) : null
      }
    />
  )
}
