import type { Route } from 'next'
import { paginate } from '@indus/ops-core'
import { Card } from '@indus/ops-ui/card'
import { ButtonLink } from '@indus/ops-ui/controls'
import { DocumentPages, DocumentViewer } from '@indus/ops-ui/document'
import { Chip } from '@indus/ops-ui/status'
import { T5Document } from '@indus/ops-ui/templates'
import OrderTabEmpty from '../../../../../components/orders/OrderTabEmpty'
import RequestAckButton from '../../../../../components/orders/confirmation/RequestAckButton'
import TermChange from '../../../../../components/orders/confirmation/TermChange'
import { getConfirmation } from '../../../../../data/order-confirmation'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { orderRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 38 · Order confirmation (S24-T02, T5 Document on well): the order acknowledgement as it will print (and the
 * advance proforma, ?doc=pi), the #26 card (Review, the Owner's: it carries client prices), the terms on this order
 * with a logged Change, and what sending does.
 */
export default async function OrdersRefConfirmationPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/orders/${ref}/confirmation`))
  const r = routeParam(orderRef, ref)
  const show = (await searchParams).doc === 'pi' ? 'pi' : 'oa'
  const v = await getConfirmation(r, show)
  // A fixture order outside production has no row: the tab's empty state (the layout 404s in production).
  if (!v) return <OrderTabEmpty tab="confirmation" orderRef={ref} />
  const owner = user.role === 'owner'
  const base = `/orders/${v.orderRef}/confirmation`
  return (
    <T5Document
      well={
        <div data-built="order-confirmation" className="contents">
          <DocumentViewer
            fileName={`${v.doc.data.no.split(' ')[0]!.replace(/\//g, '-')}.pdf`}
            pageCount={paginate(v.doc.data).length}
            caption={v.sent ? 'A4' : 'A4 · draft'}
            className="h-full w-full"
          >
            <DocumentPages data={v.doc.data} letterhead={v.doc.letterhead} scale="m" />
          </DocumentViewer>
        </div>
      }
      sideLabel="Acknowledgement and terms"
      side={
        <div className="flex flex-col gap-3.5">
          {v.hasAdvance ? (
            <nav aria-label="Document" className="flex gap-1.5">
              <a
                href={base}
                aria-current={show === 'oa' ? 'page' : undefined}
                className="io-focus rounded-io-pill"
              >
                <Chip tone={show === 'oa' ? 'navy' : 'n'} label="Order acknowledgement" />
              </a>
              <a
                href={`${base}?doc=pi`}
                aria-current={show === 'pi' ? 'page' : undefined}
                className="io-focus rounded-io-pill"
              >
                <Chip tone={show === 'pi' ? 'navy' : 'n'} label="Proforma" />
              </a>
            </nav>
          ) : null}
          <Card eyebrow="Acknowledgement">
            <div className="flex flex-col gap-2 text-[13px]">
              {v.sent ? (
                <p className="m-0">
                  Sent {v.sent.at} to {v.sent.to.join(', ')}.
                </p>
              ) : v.card && ['proposed', 'later'].includes(v.card.state) ? (
                <>
                  <p className="m-0">The acknowledgement waits for you in Review.</p>
                  <div>
                    <ButtonLink
                      variant="primary"
                      href={
                        `/review?record=${encodeURIComponent(`enquiry:${v.enquiryId}`)}` as Route
                      }
                    >
                      Review and send
                    </ButtonLink>
                  </div>
                </>
              ) : v.stage === 'confirmed' ? (
                <>
                  <p className="m-0">
                    {v.card
                      ? `The last draft is ${v.card.state.replace(/_/g, ' ')}.`
                      : 'Not drafted yet.'}
                  </p>
                  <RequestAckButton
                    orderRef={v.orderRef}
                    orderId={v.orderId}
                    label="Draft acknowledgement"
                  />
                </>
              ) : (
                <p className="m-0">Acknowledged.</p>
              )}
            </div>
          </Card>
          <Card eyebrow="Terms on this order">
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0 text-[12.5px]">
              {v.terms.map((t) => (
                <li key={t.category} className="flex flex-col gap-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium">{t.label}</span>
                    {owner && v.stage === 'confirmed' && !v.sent ? (
                      <TermChange
                        orderRef={v.orderRef}
                        orderId={v.orderId}
                        category={t.category}
                        label={t.label}
                        text={t.text}
                      />
                    ) : null}
                  </span>
                  <span className="text-io-ink-2">{t.text}</span>
                  {t.source === 'order' ? (
                    <span className="text-io-ink-3 text-[11.5px]">
                      Changed for this order{t.changedBy ? ` by ${t.changedBy}` : ''}: {t.reason}
                    </span>
                  ) : null}
                </li>
              ))}
              {!v.terms.length ? (
                <li className="text-io-ink-2">The quotation carried no terms.</li>
              ) : null}
            </ul>
          </Card>
          <Card
            eyebrow="On send"
            text={
              v.hasAdvance
                ? 'Sending moves the order to Advance and starts the advance reminders. Supplier POs stay on hold until the advance is received. Saved to the enquiry files.'
                : 'Sending moves the order to Production. Saved to the enquiry files.'
            }
          />
        </div>
      }
    />
  )
}
