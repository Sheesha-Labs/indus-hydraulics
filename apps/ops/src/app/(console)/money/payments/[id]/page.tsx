import PaymentView from '../../../../../components/money/PaymentView'
import ReviewSkeleton from '../../../../../components/skeleton/ReviewSkeleton'
import { paymentView } from '../../../../../server/money/payments'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { recordId, routeParam } from '../../../../../lib/route-params'

/**
 * Board 204 · Supplier payment (S27-T04, single approver): every check, the instruction (the IBAN masked for anyone
 * but the Owner), Approve and Mark as paid for the Owner. Never by the Assistant.
 */
export default async function MoneyPaymentsIdPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await requireOpsUser().catch(signInFor(`/money/payments/${id}`))
  const v = await paymentView(routeParam(recordId, id), user).catch(() => null)
  if (!v)
    return (
      <ReviewSkeleton
        variant="single-approver"
        crumb="Money / Payments"
        title="Supplier payment"
        sprint="S27"
        what="Board 204: one supplier payment, its checks and the bank call-back, for one approver."
      />
    )
  return <PaymentView v={v} isOwner={user.role === 'owner'} />
}
