import ProfitView from '../../../../../components/orders/profit/ProfitView'
import OrderTabEmpty from '../../../../../components/orders/OrderTabEmpty'
import { profitView } from '../../../../../server/orders/profit'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { orderRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 73 · Order profit (S26-T04, T2): estimate against actual per cost kind, margin against the 12% floor, the
 * cost of money still owed and the close rule. Figures are masked for a Helper without margins.
 */
export default async function OrdersRefProfitPage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/orders/${ref}/profit`))
  const v = await profitView(routeParam(orderRef, ref), user)
  if (!v) return <OrderTabEmpty tab="profit" orderRef={ref} />
  return <ProfitView v={v} isOwner={user.role === 'owner'} />
}
