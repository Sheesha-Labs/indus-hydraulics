import InspectionView from '../../../../../components/orders/inspection/InspectionView'
import OrderTabEmpty from '../../../../../components/orders/OrderTabEmpty'
import { inspectionView } from '../../../../../server/orders/inspection'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { orderRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 42 · Inspection check (S25-T02, T2): per supplier PO, the booking, the ITP results, the certificate checks
 * and the decision. Release with an exception is the Owner's alone.
 */
export default async function OrdersRefInspectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/orders/${ref}/inspection`))
  const r = routeParam(orderRef, ref)
  const sp = await searchParams
  const v = await inspectionView(r)
  if (!v?.pos.length) return <OrderTabEmpty tab="inspection" orderRef={ref} />
  const selected = typeof sp.po === 'string' && /^[0-9a-f-]{36}$/i.test(sp.po) ? sp.po : null
  return <InspectionView v={v} selected={selected} isOwner={user.role === 'owner'} />
}
