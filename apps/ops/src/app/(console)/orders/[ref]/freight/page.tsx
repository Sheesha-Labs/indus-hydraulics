import FreightView from '../../../../../components/orders/freight/FreightView'
import SplitView from '../../../../../components/orders/freight/SplitView'
import OrderTabEmpty from '../../../../../components/orders/OrderTabEmpty'
import { listForwarders } from '../../../../../server/directory/forwarders'
import { freightView } from '../../../../../server/orders/freight'
import { splitView } from '../../../../../server/orders/shipments'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { orderRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 43 · Freight quotes (S25-T03, T04; T6): the shipment's cargo and budget, every forwarder's quote in USD at
 * the rate of its date with the missing components priced, arrival against the client's date, margin after freight
 * against the 12% floor, and the booking. Board 72 · Split shipment (S25-T05) is `?view=split`.
 */
export default async function OrdersRefFreightPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/orders/${ref}/freight`))
  const r = routeParam(orderRef, ref)
  if ((await searchParams).view === 'split') {
    const s = await splitView(r)
    if (!s) return <OrderTabEmpty tab="freight" orderRef={ref} />
    return <SplitView v={s} isOwner={user.role === 'owner'} />
  }
  const v = await freightView(r)
  if (!v) return <OrderTabEmpty tab="freight" orderRef={ref} />
  const forwarders = await listForwarders(v.deliveryPoint)
  return <FreightView v={v} forwarders={forwarders} isOwner={user.role === 'owner'} />
}
