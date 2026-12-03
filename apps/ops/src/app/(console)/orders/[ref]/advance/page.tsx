import { notFound } from 'next/navigation'
import { paginate } from '@indus/ops-core'
import { Card } from '@indus/ops-ui/card'
import { DocumentPages, DocumentViewer } from '@indus/ops-ui/document'
import { Chip } from '@indus/ops-ui/status'
import { T5Document } from '@indus/ops-ui/templates'
import AdvanceControls from '../../../../../components/orders/advance/AdvanceControls'
import OrderTabEmpty from '../../../../../components/orders/OrderTabEmpty'
import { getAdvance } from '../../../../../data/order-advance'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { orderRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 40 · Advance payment (S24-T03, T5 Document on well): the advance proforma; the advance (requested, part-paid,
 * received); the email sequence (request with the OA, reminders on working days 7 and 14, receipt); the payments
 * allocated from Zoho or recorded by hand; the hold on supplier POs. Zoho Books stays the record of money.
 */
const STEP: Record<string, string> = {
  request: 'Request · with the OA',
  reminder_1: 'Reminder 1',
  reminder_2: 'Reminder 2',
}
const STATUS: Record<string, string> = {
  planned: 'Planned',
  proposed: 'In Review',
  sent: 'Sent',
  skipped: 'Skipped',
  cancelled: 'Not needed',
}

export default async function OrdersRefAdvancePage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/orders/${ref}/advance`))
  const v = await getAdvance(routeParam(orderRef, ref))
  if (!v) notFound()
  if (!v.doc || v.pct === 0) return <OrderTabEmpty tab="advance" />
  const status = v.received
    ? `Received ${v.received}`
    : v.invoice?.status === 'part_paid'
      ? `Part-paid · ${v.currency} ${v.invoice.paid} of ${v.invoice.due}`
      : v.invoice
        ? 'Not received'
        : 'Not requested yet'
  return (
    <T5Document
      well={
        <div data-built="order-advance" className="contents">
          <DocumentViewer
            fileName={`${(v.invoice?.number ?? 'INDUS-PI-draft').replace(/\//g, '-')}.pdf`}
            pageCount={paginate(v.doc.data).length}
            caption={v.invoice?.number ? 'A4' : 'A4 · draft'}
            className="h-full w-full"
          >
            <DocumentPages data={v.doc.data} letterhead={v.doc.letterhead} scale="m" />
          </DocumentViewer>
        </div>
      }
      sideLabel="Advance"
      side={
        <div className="flex flex-col gap-3.5">
          <Card eyebrow="Advance">
            <div className="flex flex-col gap-1.5 text-[13px]">
              <p className="m-0 text-[15px] font-medium tabular-nums">
                {v.pct}% · {v.currency} {v.amount ?? '—'}
              </p>
              <p className="m-0 flex items-center gap-2">
                <Chip
                  tone={v.received ? 'ok' : v.invoice?.status === 'part_paid' ? 'acc' : 'warn'}
                  label={status}
                />
                <span className="text-io-ink-2">due on receipt</span>
              </p>
              {v.invoice?.status === 'part_paid' && !v.received ? (
                <p className="text-io-ink-2 m-0 text-[12px]">
                  Below the release percentage: the supplier POs stay on hold.
                </p>
              ) : null}
              {v.heldPos ? (
                <p className="text-io-ink-2 m-0 text-[12px]">
                  {v.heldPos} approved supplier PO{v.heldPos === 1 ? '' : 's'} wait for the advance.
                </p>
              ) : null}
            </div>
          </Card>
          <Card eyebrow="Email sequence">
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px]">
              {v.steps.map((s) => (
                <li key={s.step} className="flex items-center justify-between gap-2">
                  <span>{STEP[s.step] ?? s.step}</span>
                  <span className="text-io-ink-2 tabular-nums">
                    {s.dueOn} · {STATUS[s.status] ?? s.status}
                  </span>
                </li>
              ))}
              <li className="flex items-center justify-between gap-2">
                <span>Receipt confirmation</span>
                <span className="text-io-ink-2">On match</span>
              </li>
            </ul>
          </Card>
          {v.payments.length ? (
            <Card eyebrow="Received">
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px]">
                {v.payments.map((p, i) => (
                  <li key={i}>
                    <span className="tabular-nums">
                      {v.currency} {p.amount} · {p.on}
                    </span>
                    {p.manual ? <span className="text-io-ink-3"> · not in Zoho yet</span> : null}
                    {p.reference ? (
                      <span className="text-io-ink-2 block text-[12px]">{p.reference}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
          {!v.received ? (
            <AdvanceControls
              orderRef={v.orderRef}
              orderId={v.orderId}
              hold={v.hold}
              isOwner={user.role === 'owner'}
              canRemind={!!v.invoice && v.stage === 'advance'}
              currency={v.currency}
            />
          ) : null}
        </div>
      }
    />
  )
}
