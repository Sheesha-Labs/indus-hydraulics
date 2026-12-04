import { resourceEffectLine, type ResourceOption } from '@indus/ops-core'
import { Card, List } from '@indus/ops-ui/card'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip } from '@indus/ops-ui/status'
import { X1Exception } from '@indus/ops-ui/templates'
import Link from 'next/link'
import type { SupplierIssueView } from '../../../server/orders/exceptions/supplier-issue'
import ExceptionEmailCard from './ExceptionEmailCard'
import {
  ChooseOption,
  DraftIssueEmail,
  OfferForm,
  OpenIssue,
  ResolveIssue,
} from './SupplierIssueControls'

/**
 * Board 197 · Supplier can't deliver (S28-T03, X1). What happened (the supplier's words), the options with their
 * margin and client-date effect (computed in ops-core, masked for a Helper without margins), the documents the
 * decision drafts (replacement PO, -C cancellation, advance refund request) and the client notice (no supplier named).
 * States: supplier silent, price change (extra option), a new supplier not through the checks, a lapsed quote.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const short = (key: string) => `${Number(key.slice(8, 10))} ${MONTHS[Number(key.slice(5, 7)) - 1]}`

function effect(o: ResourceOption, masked: boolean) {
  const line = resourceEffectLine(o)
  return masked ? line.replace('Margin unknown', 'Margin hidden') : line
}

function FlagNote({ o, orderRef }: { o: ResourceOption; orderRef: string }) {
  if (o.flags.includes('supplier_not_approved'))
    return (
      <p className="text-io-warn m-0 text-[12px]">
        ! Supplier not through the new-supplier checks ·{' '}
        <Link href="/suppliers" className="text-io-accent io-focus underline">
          Onboard
        </Link>
      </p>
    )
  if (o.flags.includes('quote_lapsed'))
    return (
      <p className="text-io-warn m-0 text-[12px]">
        ! Quote lapsed · ask the supplier to hold the price (#23)
      </p>
    )
  if (o.flags.includes('below_minimum'))
    return <p className="text-io-bad m-0 text-[12px]">Below the hard minimum · not offered</p>
  if (o.flags.includes('below_floor'))
    return <p className="text-io-warn m-0 text-[12px]">Below floor · needs your reason</p>
  if (o.flags.includes('split_delivery'))
    return (
      <p className="text-io-ink-3 m-0 text-[12px]">
        Needs a{' '}
        <Link
          href={`/orders/${orderRef}/freight?view=split`}
          className="text-io-accent io-focus underline"
        >
          split delivery
        </Link>
      </p>
    )
  return null
}

const DOC_TONE: Record<string, 'ok' | 'warn' | 'n'> = {
  draft: 'n',
  approved: 'ok',
  sent: 'ok',
  agreed: 'ok',
}

export default function SupplierIssueException({ v }: { v: SupplierIssueView }) {
  const open = v.status === 'open'
  const live = v.status === 'open' || v.status === 'decided'
  const chosen = v.decision?.optionKey ?? null
  const email = (p: string) => v.emails.find((e) => e.purpose === p) ?? null
  const notice = email('client_notice')
  const cancel = email('supplier_cancellation')
  const refund = email('refund_request')
  const pickedOption = v.options.find((o) => o.key === chosen) ?? null
  const dateMoves = (pickedOption ?? v.options.find((o) => o.suggested))?.slipWorkingDays
  const crumb = `Orders / ${v.orderRef}${v.supplierPo?.number ? ` · ${v.supplierPo.number}` : ''}`
  return (
    <X1Exception
      header={
        <PageHeader
          crumb={crumb}
          title={v.title}
          {...(v.exceptionId
            ? {
                chip:
                  v.status === 'resolved'
                    ? { tone: 'ok' as const, label: 'Resolved' }
                    : v.status === 'cancelled'
                      ? { tone: 'n' as const, label: 'Cancelled' }
                      : { tone: 'bad' as const, label: 'Supplier issue' },
              }
            : {})}
        />
      }
      main={
        <div data-built="exception-cannot-deliver" className="flex flex-col gap-4">
          {!v.exceptionId ? (
            v.poLines.length ? (
              <Card eyebrow="Not open" text="Which line, and what the supplier said.">
                <OpenIssue orderRef={v.orderRef} lines={v.poLines} />
              </Card>
            ) : (
              <Card
                eyebrow="Nothing to open"
                text="No supplier PO on this order has gone to a supplier yet."
              />
            )
          ) : null}
          {v.what ? (
            <Card eyebrow="What happened">
              <div className="border-io-line rounded-io-ctl bg-io-well text-io-ink border px-3.5 py-3 text-[13px] leading-[1.5]">
                {v.supplierPo?.supplierName.split(/\s+/)[0]}, {short(v.what.at.slice(0, 10))}:{' '}
                {v.what.trigger === 'silent'
                  ? (v.what.quote ?? 'No reply since the ready date, after three chasers.')
                  : v.what.quote
                    ? `“${v.what.quote}”`
                    : v.what.trigger === 'price_change'
                      ? 'The supplier changed the price.'
                      : 'The supplier cannot deliver.'}
              </div>
              {open ? (
                <div className="mt-3">
                  <OfferForm
                    orderRef={v.orderRef}
                    exceptionId={v.exceptionId!}
                    leadWeeks={v.offer.replacementLeadWeeks}
                    newUnitPrice={v.offer.newUnitPrice}
                    priceChange={v.what.trigger === 'price_change'}
                  />
                </div>
              ) : null}
            </Card>
          ) : null}
          {v.exceptionId ? (
            v.options.length ? (
              <ul
                data-part="options"
                aria-label="Ways out"
                className="m-0 grid list-none grid-cols-3 gap-3 p-0"
              >
                {v.options.map((o) => (
                  <li
                    key={o.key}
                    data-state={chosen === o.key || (!chosen && o.suggested) ? 'on' : 'off'}
                    className="border-io-line rounded-io-card bg-io-card data-[state=on]:border-io-accent flex flex-col gap-2 border px-4 py-3.5 data-[state=on]:shadow-[0_0_0_1px_var(--io-accent)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="m-0 text-[14px] font-medium">{o.title}</h3>
                      {o.suggested ? <Chip tone="acc" label="Suggested" /> : null}
                      {chosen === o.key ? <Chip tone="ok" label="Chosen" /> : null}
                    </div>
                    <p className="text-io-ink-3 m-0 text-[12.5px]">{o.sub}</p>
                    <p className="bg-io-well rounded-io-ctl text-io-ink m-0 px-2.5 py-2 text-[12.5px] tabular-nums">
                      {effect(o, v.marginsMasked)}
                    </p>
                    <FlagNote o={o} orderRef={v.orderRef} />
                    {open &&
                    !o.flags.includes('below_minimum') &&
                    !o.flags.includes('supplier_not_approved') &&
                    !o.flags.includes('quote_lapsed') ? (
                      <ChooseOption
                        orderRef={v.orderRef}
                        exceptionId={v.exceptionId!}
                        optionKey={o.key}
                        needsReason={o.flags.includes('below_floor')}
                        label={`Choose ${o.title.toLowerCase()}`}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <Card
                eyebrow="Options"
                text="No captured alternative covers these lines yet, and the supplier has offered nothing. Record their offer, or source again from the enquiry's Compare."
              />
            )
          ) : null}
          {v.status === 'decided' && v.exceptionId ? (
            <Card
              eyebrow="When it is done"
              text="Once the replacement PO is approved and the emails have gone, mark the issue resolved; the next issue on this PO can then open."
            >
              <ResolveIssue orderRef={v.orderRef} exceptionId={v.exceptionId} />
            </Card>
          ) : null}
          {v.documents.length ? (
            <Card eyebrow="Documents">
              <List
                items={v.documents.map((d) => ({
                  key: d.key,
                  mark: d.key === 'refund' ? 'warn' : 'todo',
                  title: d.label,
                  sub: d.sub,
                  right: (
                    <Chip tone={DOC_TONE[d.status] ?? 'n'} label={d.status.replace(/_/g, ' ')} />
                  ),
                }))}
              />
            </Card>
          ) : null}
        </div>
      }
      side={
        v.exceptionId ? (
          <div className="flex flex-col gap-3">
            <ExceptionEmailCard
              eyebrow="Client update"
              to={v.client.contactName ?? v.client.contactEmail}
              mailbox="sales"
              body={notice?.body ?? null}
              state={notice?.state ?? null}
              empty={
                chosen && !dateMoves
                  ? 'Client date not affected: no update is needed.'
                  : 'Drafted once an option is chosen.'
              }
            >
              {live && chosen && dateMoves ? (
                <DraftIssueEmail
                  orderRef={v.orderRef}
                  exceptionId={v.exceptionId}
                  purpose="client_notice"
                  primary
                  redraft={!!notice}
                />
              ) : null}
            </ExceptionEmailCard>
            {chosen === 'resource' || chosen === 'partial' ? (
              <ExceptionEmailCard
                eyebrow="To the supplier · cancellation"
                to={v.supplierPo?.contactName ?? v.supplierPo?.contactEmail ?? null}
                mailbox="purchase"
                body={cancel?.body ?? null}
                state={cancel?.state ?? null}
              >
                {live ? (
                  <DraftIssueEmail
                    orderRef={v.orderRef}
                    exceptionId={v.exceptionId}
                    purpose="supplier_cancellation"
                    primary={false}
                    redraft={!!cancel}
                  />
                ) : null}
              </ExceptionEmailCard>
            ) : null}
            {v.documents.some((d) => d.key === 'refund') ? (
              <ExceptionEmailCard
                eyebrow="To the supplier · advance refund"
                to={v.supplierPo?.contactName ?? v.supplierPo?.contactEmail ?? null}
                mailbox="purchase"
                body={refund?.body ?? null}
                state={refund?.state ?? null}
              >
                {live ? (
                  <DraftIssueEmail
                    orderRef={v.orderRef}
                    exceptionId={v.exceptionId}
                    purpose="refund_request"
                    primary={false}
                    redraft={!!refund}
                  />
                ) : null}
              </ExceptionEmailCard>
            ) : null}
            <Chip tone="n" label="Each drafted email waits in Review for a person" />
          </div>
        ) : null
      }
    />
  )
}
