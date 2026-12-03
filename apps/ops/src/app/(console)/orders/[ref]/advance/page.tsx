import OrderTabEmpty from '../../../../../components/orders/OrderTabEmpty'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { orderRef, routeParam } from '../../../../../lib/route-params'

/** Advance tab of an order (T2, C11). S22-T06: the tab's empty state; its board arrives in S24–S26. */
export default async function OrdersRefAdvancePage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  await requireOpsUser().catch(signInFor(`/orders/${ref}/advance`))
  routeParam(orderRef, ref)
  return <OrderTabEmpty tab="advance" />
}
