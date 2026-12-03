import { Card, List } from '@indus/ops-ui/card'
import { LinkTabs } from '@indus/ops-ui/controls'
import { PageHeader } from '@indus/ops-ui/shell'
import { Chip } from '@indus/ops-ui/status'
import { X1Exception } from '@indus/ops-ui/templates'
import Link from 'next/link'
import type { ClientChangeView } from '../../../server/orders/exceptions/client-change'
import {
  ChargeOptions,
  DraftChange,
  OpenChange,
  ResolveChange,
  SupplierAnswer,
} from './ClientChangeControls'
import ExceptionEmailCard from './ExceptionEmailCard'

/**
 * Board 198 · Client changes or cancels (S28-T04, X1). Tabs Date · Quantity · Cancel; the client's words; what each
 * supplier line allows and what it costs Indus; the charge to the client under the terms clause (text from the
 * preset); the client reply on the right (the Owner approves it: it states an amount). States: a supplier that
 * cannot cancel, a change after shipment (claim, board 199), a quantity increase (priced from the enquiry, never here).
 */
export type ChangeTab = 'date' | 'quantity' | 'cancel'
const KIND: Record<ChangeTab, 'date_change' | 'quantity_change' | 'cancellation'> = {
  date: 'date_change',
  quantity: 'quantity_change',
  cancel: 'cancellation',
}
const TONE: Record<string, 'ok' | 'warn' | 'bad' | 'n'> = {
  yes: 'ok',
  yes_with_fee: 'warn',
  no_in_production: 'bad',
  unknown: 'n',
  shipped: 'bad',
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const short = (key: string) => `${Number(key.slice(8, 10))} ${MONTHS[Number(key.slice(5, 7)) - 1]}`
const money = (v: string | null) =>
  v == null ? '—' : Math.round(Number(v)).toLocaleString('en-US')

export default function ClientChangeException({ v, tab }: { v: ClientChangeView; tab: ChangeTab }) {
  const kind = v.change?.kind ?? KIND[tab]
  const activeTab: ChangeTab =
    kind === 'date_change' ? 'date' : kind === 'quantity_change' ? 'quantity' : 'cancel'
  const open = v.status === 'open'
  const live = open || v.status === 'decided'
  const base = `/orders/${v.orderRef}/exceptions/client-change`
  const reply = v.emails.find((e) => e.purpose === 'client_reply') ?? null
  const amendments = v.emails.filter((e) => e.purpose.startsWith('amend:'))
  const increase =
    kind === 'quantity_change' &&
    v.change &&
    v.change.orderLineIds.every((id) => {
      const l = v.orderLines.find((x) => x.id === id)
      return l && (v.change!.newQty[id] ?? 0) > Number(l.qty)
    })
  const suppliers = [...new Set(v.rows.map((r) => r.supplierName.split(/\s+/)[0]))]
  const options = [
    {
      value: 'per_terms',
      title: v.clause?.pct != null ? `Charge ${v.clause.pct}%` : 'Charge per terms',
      sub: v.charge.perTermsBlocked ?? `Per terms · ${v.currency} ${money(v.charge.perTerms)}`,
    },
    {
      value: 'cost_only',
      title: `Charge cost only${v.charge.costOnly ? ` · ${v.currency} ${money(v.charge.costOnly)}` : ''}`,
      sub: v.charge.costOnly ? 'Regular client; keep goodwill' : 'Cost not known yet',
    },
    { value: 'waive', title: 'Waive' },
  ]
  return (
    <X1Exception
      header={
        <PageHeader
          crumb={`Orders / ${v.orderRef} · ${v.client.clientPo}`}
          title="Client change"
          tabs={
            <LinkTabs
              aria-label="Kind of change"
              tabsStyle="record"
              active={activeTab}
              items={[
                { key: 'date', label: 'Date', href: `${base}?tab=date` },
                { key: 'quantity', label: 'Quantity', href: `${base}?tab=quantity` },
                { key: 'cancel', label: 'Cancel', href: `${base}?tab=cancel` },
              ]}
            />
          }
        />
      }
      main={
        <div data-built="exception-client-change" className="flex flex-col gap-4">
          {!v.exceptionId ? (
            v.shipped ? (
              <Card
                eyebrow="Shipped"
                text="The order has shipped: use a return and a claim instead."
              >
                <Link
                  href={`/orders/${v.orderRef}/exceptions/claim`}
                  className="text-io-accent io-focus text-[12.5px] underline"
                >
                  Open a claim (199)
                </Link>
              </Card>
            ) : (
              <Card eyebrow="Not open" text="Which lines, and what the client asked for.">
                <OpenChange orderRef={v.orderRef} kind={KIND[tab]} lines={v.orderLines} />
              </Card>
            )
          ) : null}
          {v.change ? (
            <Card
              eyebrow={`${kind === 'cancellation' ? 'Cancellation' : kind === 'date_change' ? 'Date change' : 'Quantity change'} · ${short(v.change.at.slice(0, 10))}`}
            >
              <div className="border-io-line rounded-io-ctl bg-io-well text-io-ink border px-3.5 py-3 text-[13px] leading-[1.5]">
                {v.change.quote ? `“${v.change.quote}”` : 'Recorded from a call.'}
                {v.change.newDate ? ` · new date ${short(v.change.newDate)}` : ''}
              </div>
            </Card>
          ) : null}
          {increase ? (
            <Card
              eyebrow="Quantity increase"
              text="A larger quantity is an addition: ask the suppliers through an RFQ change and price it from the enquiry. No price goes to the client from this page."
            />
          ) : null}
          {v.rows.length ? (
            <section className="border-io-line rounded-io-card bg-io-card overflow-hidden border">
              <table className="w-full border-separate border-spacing-0 text-[12.5px]">
                <thead>
                  <tr className="text-io-ink-3 text-left text-[11px] tracking-wide uppercase">
                    <th className="border-io-line border-b px-4 py-2.5 font-medium">
                      Supplier · line
                    </th>
                    <th className="border-io-line border-b px-4 py-2.5 font-medium">
                      {kind === 'date_change' ? 'Can move?' : 'Can cancel?'}
                    </th>
                    <th className="border-io-line border-b px-4 py-2.5 font-medium">
                      Cost to Indus
                    </th>
                    <th className="border-io-line border-b px-4 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {v.rows.map((r) => (
                    <tr key={r.supplierPoLineId}>
                      <td className="border-io-line border-b px-4 py-2.5">
                        {r.supplierName.split(/\s+/)[0]} · line {r.lineNo}{' '}
                        {r.description.toLowerCase()}
                      </td>
                      <td className="border-io-line border-b px-4 py-2.5">
                        {r.impact.label}
                        {r.askedAt ? (
                          <span className="text-io-ink-3">
                            {' '}
                            · asked {short(r.askedAt.slice(0, 10))}
                          </span>
                        ) : null}
                      </td>
                      <td className="border-io-line border-b px-4 py-2.5 tabular-nums">
                        {v.marginsMasked
                          ? 'Hidden'
                          : r.impact.costToIndusAed == null
                            ? '—'
                            : `AED ${money(r.impact.costToIndusAed)}`}
                      </td>
                      <td className="border-io-line border-b px-4 py-2.5">
                        {open && r.impact.canChange === 'unknown' ? (
                          <SupplierAnswer
                            orderRef={v.orderRef}
                            exceptionId={v.exceptionId!}
                            supplierPoLineId={r.supplierPoLineId}
                            supplierPoId={r.supplierPoId}
                            asked={!!r.askedAt}
                          />
                        ) : (
                          <Chip
                            tone={TONE[r.impact.canChange] ?? 'n'}
                            label={
                              r.impact.canChange === 'no_in_production' ||
                              r.impact.canChange === 'shipped'
                                ? 'Keep'
                                : kind === 'date_change'
                                  ? 'Move'
                                  : 'Cancel'
                            }
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}
          {v.exceptionId && kind !== 'date_change' && !increase ? (
            <Card eyebrow="Charge to client per terms">
              {v.clause ? (
                <div className="border-io-line rounded-io-ctl bg-io-well text-io-ink border px-3.5 py-3 text-[13px]">
                  {v.clause.code} · {v.clause.title}: “{v.clause.body}”
                  {v.clause.awaitingSignoff ? (
                    <span className="ml-2">
                      <Chip tone="warn" label="Awaiting sign-off" />
                    </span>
                  ) : null}
                </div>
              ) : (
                <p className="text-io-ink-2 m-0 text-[12.5px]">
                  No cancellation clause in this client’s terms.
                </p>
              )}
              <dl className="border-io-line rounded-io-ctl m-0 mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border px-3.5 py-3 text-[12px] tabular-nums">
                <dt>Cancelled value</dt>
                <dd className="m-0 text-right">
                  {v.currency} {money(v.cancelledValue)}
                </dd>
                {v.charge.perTerms ? (
                  <>
                    <dt>Charge at {v.clause?.pct}%</dt>
                    <dd className="m-0 text-right">
                      {v.currency} {money(v.charge.perTerms)}
                    </dd>
                  </>
                ) : null}
                <dt>Cost to Indus</dt>
                <dd className="m-0 text-right">
                  {v.marginsMasked
                    ? 'Hidden'
                    : v.costToIndusAed == null
                      ? 'Not known yet'
                      : `AED ${money(v.costToIndusAed)}${v.charge.costOnly ? ` (${v.currency} ${money(v.charge.costOnly)})` : ''}`}
                </dd>
              </dl>
              <div className="mt-3">
                <ChargeOptions
                  orderRef={v.orderRef}
                  exceptionId={v.exceptionId}
                  items={options}
                  decided={v.status === 'open' ? null : v.charge.policy}
                  suggested={v.charge.costOnly ? 'cost_only' : 'waive'}
                />
              </div>
            </Card>
          ) : null}
          {v.exceptionId && kind === 'date_change' && open ? (
            <Card
              eyebrow="Decide"
              text="Moving the date charges nothing; the suppliers are asked to plan the later dispatch."
            >
              <ChargeOptions
                orderRef={v.orderRef}
                exceptionId={v.exceptionId}
                items={[{ value: 'waive', title: 'Move the date', sub: 'No charge' }]}
                decided={null}
                suggested="waive"
              />
            </Card>
          ) : null}
          {v.status === 'decided' && v.exceptionId ? (
            <Card
              eyebrow="When it is done"
              text="Once the revised OA is issued and the emails have gone, mark the change applied."
            >
              <ResolveChange orderRef={v.orderRef} exceptionId={v.exceptionId} />
            </Card>
          ) : null}
        </div>
      }
      side={
        v.exceptionId ? (
          <div className="flex flex-col gap-3">
            <ExceptionEmailCard
              eyebrow="To client"
              to={v.client.contactName ?? v.client.contactEmail}
              mailbox="sales"
              body={reply?.body ?? null}
              state={reply?.state ?? null}
              empty="Drafted once the charge is decided."
            >
              {live && v.status === 'decided' ? (
                <DraftChange
                  orderRef={v.orderRef}
                  exceptionId={v.exceptionId}
                  what="client_reply"
                  primary
                  label={reply ? 'Redraft' : 'Draft for review'}
                />
              ) : null}
            </ExceptionEmailCard>
            <Card eyebrow="Also drafted">
              <List
                items={[
                  {
                    key: 'amend',
                    mark: amendments.length ? 'ok' : 'todo',
                    title: `PO amendments${suppliers.length ? ` to ${suppliers.join(' and ')}` : ''}`,
                    sub: amendments.length
                      ? `${amendments.length} drafted · purchase@, each in its thread`
                      : 'purchase@ · each in its thread',
                  },
                  ...(v.oaRevision
                    ? [
                        {
                          key: 'oa',
                          mark: 'todo' as const,
                          title: `Revised order acknowledgement · ${v.oaRevision.number ?? ''}`,
                          sub: v.oaRevision.status,
                        },
                      ]
                    : []),
                  ...(v.advancePaid && kind !== 'date_change'
                    ? [
                        {
                          key: 'credit',
                          mark: 'todo' as const,
                          title: 'Credit note on the advance, if refunded',
                          sub: 'Money · P21',
                        },
                      ]
                    : []),
                ]}
              />
              {live && v.status === 'decided' && v.rows.length ? (
                <div className="mt-2">
                  <DraftChange
                    orderRef={v.orderRef}
                    exceptionId={v.exceptionId}
                    what="po_amendments"
                    primary={false}
                    label="Draft the PO amendments"
                  />
                </div>
              ) : null}
            </Card>
            <Chip tone="n" label="Each drafted email waits in Review for a person" />
          </div>
        ) : null
      }
    />
  )
}
