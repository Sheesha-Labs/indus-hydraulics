import DocumentsView from '../../../../../components/orders/documents/DocumentsView'
import OrderTabEmpty from '../../../../../components/orders/OrderTabEmpty'
import { documentsView } from '../../../../../server/orders/shipping-docs'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { orderRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 44 · Shipping documents (S26-T01, T5): the checklist grouped by who issues each document, the packing list
 * per shipment, and the client pack (reverse identifier check and certificate policy before it is built).
 */
export default async function OrdersRefDocumentsPage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/orders/${ref}/documents`))
  const v = await documentsView(routeParam(orderRef, ref))
  if (!v) return <OrderTabEmpty tab="documents" orderRef={ref} />
  return <DocumentsView v={v} isOwner={user.role === 'owner'} />
}
