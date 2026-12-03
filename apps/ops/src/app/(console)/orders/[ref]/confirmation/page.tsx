import OrderTabEmpty from '../../../../../components/orders/OrderTabEmpty'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { orderRef, routeParam } from '../../../../../lib/route-params'

/** Confirmation tab of an order (T2, C11). S22-T06: the tab's empty state; its board arrives in S24–S26. */
export default async function OrdersRefConfirmationPage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  await requireOpsUser().catch(signInFor(`/orders/${ref}/confirmation`))
  routeParam(orderRef, ref)
  return <OrderTabEmpty tab="confirmation" />
}
