import DeliveryView from '../../../../../components/orders/delivery/DeliveryView'
import OrderTabEmpty from '../../../../../components/orders/OrderTabEmpty'
import { deliveryView } from '../../../../../server/orders/delivery'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { orderRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 45 · Delivery and proof of delivery (S26-T02, T5): per shipment the tracking timeline, the delivery note, the
 * signed copy and the condition. Delivery closes only on the signed copy.
 */
export default async function OrdersRefDeliveryPage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  await requireOpsUser().catch(signInFor(`/orders/${ref}/delivery`))
  const v = await deliveryView(routeParam(orderRef, ref))
  if (!v?.shipments.length) return <OrderTabEmpty tab="delivery" orderRef={ref} />
  return <DeliveryView v={v} />
}
