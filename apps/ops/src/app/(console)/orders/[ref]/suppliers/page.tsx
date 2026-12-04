import type { Route } from 'next'
import { paginate } from '@indus/ops-core'
import { Card } from '@indus/ops-ui/card'
import { ButtonLink } from '@indus/ops-ui/controls'
import { DocumentPages, DocumentViewer } from '@indus/ops-ui/document'
import { Chip } from '@indus/ops-ui/status'
import { T5Document } from '@indus/ops-ui/templates'
import OrderTabEmpty from '../../../../../components/orders/OrderTabEmpty'
import MatchingView from '../../../../../components/orders/matching/MatchingView'
import ChasingView from '../../../../../components/orders/chasing/ChasingView'
import { chasingView } from '../../../../../server/orders/production'
import { getOrderMatching } from '../../../../../data/order-matching'
import { getOrderPos } from '../../../../../data/order-suppliers'
import { getPoPayments } from '../../../../../data/money/po-payments'
import PreparePaymentsButton from '../../../../../components/orders/payments/PreparePaymentsButton'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { orderRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 70 · Supplier purchase orders (S24-T04, T5 inside the order cockpit): one PO per supplier; the PO as the
 * supplier will read it (no client identifier on any field), its checks, its #28 card (the Owner's alone) and the
 * hold until the client's advance.
 */
export default async function OrdersRefSuppliersPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/orders/${ref}/suppliers`))
  const r = routeParam(orderRef, ref)
  const sp = await searchParams
  const poId = typeof sp.po === 'string' && /^[0-9a-f-]{36}$/i.test(sp.po) ? sp.po : null
  // S25-T01 (board 41): ?view=chasing is the production chasing of the order's POs.
  if (sp.view === 'chasing') {
    const c = await chasingView(r)
    if (!c?.pos.length) return <OrderTabEmpty tab="suppliers" orderRef={ref} />
    return <ChasingView v={c} selected={poId} today={c.today} />
  }
  // S24-T05 (board 71): ?view=matching is the supplier order matching of the order's sent POs.
  if (sp.view === 'matching') {
    const m = await getOrderMatching(r, poId)
    if (!m?.view) return <OrderTabEmpty tab="suppliers" orderRef={ref} />
    return (
      <MatchingView orderRef={m.orderRef} pos={m.pos} v={m.view} isOwner={user.role === 'owner'} />
    )
  }
  const v = await getOrderPos(r, poId)
  if (!v?.current) return <OrderTabEmpty tab="suppliers" orderRef={ref} />
  const c = v.current
  const payments = c.sentAt ? await getPoPayments(c.id) : []
  const base = `/orders/${v.orderRef}/suppliers?view=po`
  return (
    <T5Document
      well={
        <div data-built="order-pos" className="contents">
          <DocumentViewer
            fileName={`${(c.number ?? 'INDUS-PO-draft').replace(/\//g, '-')}.pdf`}
            pageCount={paginate(c.doc.data).length}
            caption={c.number ? 'A4' : 'A4 · draft'}
            className="h-full w-full"
          >
            <DocumentPages data={c.doc.data} letterhead={c.doc.letterhead} scale="m" />
          </DocumentViewer>
        </div>
      }
      sideLabel="Supplier POs"
      side={
        <div className="flex flex-col gap-3.5">
          <nav aria-label="Supplier POs" className="flex flex-wrap gap-1.5">
            {v.pos.map((p) => (
              <a
                key={p.id}
                href={`${base}&po=${p.id}`}
                aria-current={p.id === c.id ? 'page' : undefined}
                className="io-focus rounded-io-pill"
              >
                <Chip tone={p.id === c.id ? 'navy' : 'n'} label={`${p.label} · ${p.word}`} />
              </a>
            ))}
          </nav>
          <p className="m-0 text-[12.5px]">
            <Chip
              tone={v.advanceReceived ? 'ok' : 'warn'}
              label={v.advanceReceived ? 'Advance received · ready to send' : 'Held until advance'}
            />
          </p>
          <Card eyebrow="Checks">
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px]">
              {c.checks.map((k) => (
                <li key={k.label} className="flex flex-col">
                  <span className="flex items-center gap-2">
                    <Chip
                      tone={k.status === 'pass' ? 'ok' : k.status === 'warn' ? 'warn' : 'bad'}
                      label={k.status === 'pass' ? 'OK' : k.status === 'warn' ? 'Note' : 'Blocked'}
                    />
                    {k.label}
                  </span>
                  {k.detail ? (
                    <span className="text-io-ink-2 pl-1 text-[12px]">{k.detail}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
          <Card eyebrow="This PO">
            <div className="flex flex-col gap-2 text-[13px]">
              {c.sentAt ? (
                <p className="m-0">
                  Sent {c.sentAt}
                  {c.ackBy ? `; acknowledgement due ${c.ackBy}` : ''}.
                </p>
              ) : c.card && ['proposed', 'later'].includes(c.card.state) ? (
                <>
                  <p className="m-0">
                    {user.role === 'owner'
                      ? 'Waiting for your approval in Review.'
                      : 'Waiting for Krishan’s approval. Only Krishan can approve supplier POs.'}
                  </p>
                  {user.role === 'owner' ? (
                    <div>
                      <ButtonLink
                        variant="primary"
                        href={
                          `/review?record=${encodeURIComponent(`enquiry:${v.enquiryId}`)}` as Route
                        }
                      >
                        {c.held ? 'Approve and hold' : 'Review and send'}
                      </ButtonLink>
                    </div>
                  ) : null}
                </>
              ) : c.status === 'approved' ? (
                <p className="m-0">
                  {c.held
                    ? 'Approved and held until the client’s advance.'
                    : 'Approved; leaving after the undo window.'}
                </p>
              ) : (
                <p className="m-0">Drafting the card.</p>
              )}
            </div>
          </Card>
          {c.sentAt ? (
            <Card eyebrow="Payments">
              <div className="flex flex-col gap-2 text-[13px]" data-built="po-payments">
                {payments.length ? (
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {payments.map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center gap-2">
                        <a
                          href={`/money/payments/${p.id}`}
                          className="io-focus text-io-navy underline underline-offset-2"
                        >
                          {p.kind === 'advance'
                            ? 'Advance'
                            : p.kind === 'balance'
                              ? 'Balance'
                              : 'Payment'}{' '}
                          <span className="tabular-nums">
                            {p.currency}{' '}
                            {Number(p.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </span>
                        </a>
                        <Chip
                          tone={
                            p.status === 'paid'
                              ? 'ok'
                              : p.status === 'blocked'
                                ? 'bad'
                                : p.status === 'ready_for_approval' || p.status === 'approved'
                                  ? 'navy'
                                  : 'n'
                          }
                          label={p.word}
                        />
                        {!p.triggerMet ? (
                          <span className="text-io-ink-2 text-[12px]">Waiting: {p.trigger}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="m-0">
                    Prepared once the supplier’s acknowledgement or proforma matches this PO. The
                    Assistant prepares and checks payments; only Krishan approves them.
                  </p>
                )}
                <div>
                  <PreparePaymentsButton orderRef={v.orderRef} poId={c.id} />
                </div>
              </div>
            </Card>
          ) : null}
        </div>
      }
    />
  )
}
