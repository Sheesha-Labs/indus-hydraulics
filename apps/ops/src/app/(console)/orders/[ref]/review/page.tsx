import { Card } from '@indus/ops-ui/card'
import { PageHeader } from '@indus/ops-ui/shell'
import { EmptyState } from '@indus/ops-ui/states'
import { Chip } from '@indus/ops-ui/status'
import { T4Review } from '@indus/ops-ui/templates'
import ApproveAllButton from '../../../../../components/orders/review/ApproveAllButton'
import ReviewSkeleton from '../../../../../components/skeleton/ReviewSkeleton'
import ReviewCardClient from '../../../../../components/review/ReviewCardClient'
import { getOrderReview } from '../../../../../data/order-review'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { orderRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 194 · Won: one review for all order documents (S24-T01, T4 bundle). A tab per card the win produced; the
 * selected card as Review draws it (Approve this one, Edit, Later); "Approve all n remaining" for the Owner, which
 * never includes a supplier PO (§9.3: each PO is approved on its own).
 */
export default async function OrdersRefReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/orders/${ref}/review`))
  const r = routeParam(orderRef, ref)
  const sp = await searchParams
  const tab = typeof sp.card === 'string' && /^[0-9a-f-]{36}$/i.test(sp.card) ? sp.card : null
  const v = await getOrderReview(r, user, tab)
  if (!v)
    return (
      <ReviewSkeleton
        variant="bundle"
        crumb={`Orders / ${r}`}
        title="Order documents"
        sprint="S24"
        what="Board 194: one review of every document the won quotation needs."
      />
    )
  const base = `/orders/${v.orderRef}/review`
  const STATE: Record<string, string> = {
    proposed: 'Asks you',
    later: 'Later',
    queued: 'Approved',
    done: 'Done',
  }
  return (
    <T4Review
      variant="bundle"
      header={
        <PageHeader
          crumb={`Orders / ${v.orderRef}`}
          title="Order documents"
          actions={
            user.role === 'owner' ? (
              <ApproveAllButton orderRef={v.orderRef} orderId={v.orderId} remaining={v.remaining} />
            ) : null
          }
        />
      }
      documentTabs={
        <nav aria-label="Order documents" className="flex flex-wrap gap-1.5 px-6 py-2">
          {v.tabs.map((t) => (
            <a
              key={t.actionId}
              href={`${base}?card=${t.actionId}`}
              aria-current={v.card?.id === t.actionId ? 'page' : undefined}
              className="io-focus rounded-io-pill"
            >
              <Chip
                tone={v.card?.id === t.actionId ? 'navy' : t.state === 'proposed' ? 'warn' : 'n'}
                label={`${t.label} · ${STATE[t.state] ?? t.state}`}
              />
            </a>
          ))}
        </nav>
      }
      bundle={
        <div data-built="order-review" className="flex flex-col gap-3">
          <Card
            eyebrow="This order’s documents"
            text={`${v.tabs.length} card${v.tabs.length === 1 ? '' : 's'}; ${v.remaining} can be approved together. Supplier POs are approved one by one, by the Owner.`}
          />
        </div>
      }
      detail={
        v.card ? (
          <ReviewCardClient
            card={v.card}
            editing={false}
            editHref={`${base}?card=${v.card.id}`}
            closeEditHref={base}
            conflictHref={base}
          />
        ) : (
          <EmptyState
            title="Nothing to review for this order"
            text="The order acknowledgement, the supplier POs and the not-chosen notes arrive here when the order is created."
            align="left"
          />
        )
      }
    />
  )
}
