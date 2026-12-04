import InvoiceLifecycle from '../../../../../components/money/InvoiceLifecycle'
import ExceptionSkeleton from '../../../../../components/skeleton/ExceptionSkeleton'
import { invoiceLifecycleView } from '../../../../../server/money/invoice-lifecycle'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { invoiceNo, routeParam } from '../../../../../lib/route-params'

/**
 * Board 203 · Client invoice (S27-T03, X1): the states, what was received against it, the short-paid rule, the
 * reminders, disputes and the credit hold.
 */
export default async function MoneyInvoicesNoPage({ params }: { params: Promise<{ no: string }> }) {
  const { no } = await params
  const user = await requireOpsUser().catch(signInFor(`/money/invoices/${no}`))
  const invoice = routeParam(invoiceNo, no)
  const v = await invoiceLifecycleView(invoice)
  if (!v)
    return (
      <ExceptionSkeleton
        crumb="Money / Invoices"
        title={invoice}
        sprint="S27"
        what="Board 203: one client invoice from issue to paid, with reminders and disputes."
      />
    )
  return (
    <InvoiceLifecycle v={v} no={invoice.replace(/^INDUS\//, '')} isOwner={user.role === 'owner'} />
  )
}
