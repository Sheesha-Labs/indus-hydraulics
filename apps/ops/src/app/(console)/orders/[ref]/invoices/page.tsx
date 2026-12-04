import InvoicesView from '../../../../../components/orders/invoices/InvoicesView'
import OrderTabEmpty from '../../../../../components/orders/OrderTabEmpty'
import { invoicesView } from '../../../../../server/money/invoices'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { orderRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 46 · Invoicing (S26-T03, T5): the tax invoice of each delivered shipment drafted with VAT in AED, the advance
 * deducted and the due date from the order's terms; sending is the Owner's, numbered from Zoho's sequence.
 */
export default async function OrdersRefInvoicesPage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/orders/${ref}/invoices`))
  const v = await invoicesView(routeParam(orderRef, ref))
  if (!v) return <OrderTabEmpty tab="invoices" orderRef={ref} />
  return <InvoicesView v={v} isOwner={user.role === 'owner'} />
}
