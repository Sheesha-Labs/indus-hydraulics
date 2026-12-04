import { kindFromSlug } from '@indus/ops-core'
import ClaimException from '../../../../../../components/orders/exceptions/ClaimException'
import ClientChangeException from '../../../../../../components/orders/exceptions/ClientChangeException'
import CollectionException from '../../../../../../components/orders/exceptions/CollectionException'
import InspectionFailureException from '../../../../../../components/orders/exceptions/InspectionFailureException'
import ReissueException from '../../../../../../components/orders/exceptions/ReissueException'
import SupplierDocumentsException from '../../../../../../components/orders/exceptions/SupplierDocumentsException'
import SupplierIssueException from '../../../../../../components/orders/exceptions/SupplierIssueException'
import ExceptionSkeleton from '../../../../../../components/skeleton/ExceptionSkeleton'
import { reissueView } from '../../../../../../server/documents/cancel-reissue'
import { claimView } from '../../../../../../server/orders/exceptions/claims'
import { clientChangeView } from '../../../../../../server/orders/exceptions/client-change'
import { collectionView } from '../../../../../../server/orders/exceptions/collection'
import { inspectionFailureView } from '../../../../../../server/orders/exceptions/inspection'
import { supplierDocumentsView } from '../../../../../../server/orders/exceptions/supplier-documents'
import { supplierIssueView } from '../../../../../../server/orders/exceptions/supplier-issue'
import { requireOpsUser } from '../../../../../../lib/access'
import { signInFor } from '../../../../../../lib/page-access'
import type { OrderException } from '../../../../../../lib/route-params'
import { orderExceptionKind, orderRef, routeParam } from '../../../../../../lib/route-params'

const TITLE: Readonly<Record<OrderException, string>> = {
  collection: 'Ex-Dubai collection',
  'failed-inspection': 'Failed inspection',
  'cannot-deliver': 'Cannot deliver',
  'client-change': 'Client change',
  claim: 'Claim',
  'supplier-documents': 'Supplier documents missing',
  reissue: 'Reissue a document',
}

/**
 * Boards 195–201 · Order exceptions (X1). S28-T01 builds board 195 (Ex-Dubai collection), S28-T02 board 196 (failed
 * inspection), S28-T03 board 197 (supplier can't deliver), S28-T04 board 198 (client change), S28-T05
 * board 199 (claims), S28-T06 board 200 (supplier documents) and S28-T07 board 201 (cancel and reissue); the other kinds show their skeleton until they are built.
 */
export default async function OrdersRefExceptionsKindPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string; kind: string }>
  searchParams: Promise<{ tab?: string; po?: string }>
}) {
  const { ref, kind } = await params
  const { tab, po } = await searchParams
  const user = await requireOpsUser().catch(signInFor(`/orders/${ref}/exceptions/${kind}`))
  const order = routeParam(orderRef, ref)
  const exception = routeParam(orderExceptionKind, kind)
  const kindKey = kindFromSlug(exception)
  if (kindKey === 'collection') {
    const v = await collectionView(order)
    if (v) return <CollectionException v={v} />
  }
  if (kindKey === 'reissue') {
    const v = await reissueView(order)
    if (v) return <ReissueException v={v} />
  }
  if (kindKey === 'supplier_documents') {
    const v = await supplierDocumentsView(
      order,
      user,
      po && /^[0-9a-f-]{36}$/i.test(po) ? po : null
    )
    if (v) return <SupplierDocumentsException v={v} isOwner={user.role === 'owner'} />
  }
  if (kindKey === 'claim') {
    const v = await claimView(order)
    if (v) return <ClaimException v={v} />
  }
  if (kindKey === 'client_change') {
    const v = await clientChangeView(order, user)
    if (v)
      return (
        <ClientChangeException v={v} tab={tab === 'date' || tab === 'quantity' ? tab : 'cancel'} />
      )
  }
  if (kindKey === 'supplier_issue') {
    const v = await supplierIssueView(order, user)
    if (v) return <SupplierIssueException v={v} />
  }
  if (kindKey === 'inspection_failure') {
    const v = await inspectionFailureView(order)
    if (v) return <InspectionFailureException v={v} />
  }
  return (
    <ExceptionSkeleton
      crumb={`Orders / ${order}`}
      title={TITLE[exception]}
      sprint="S28"
      what="Boards 195 to 201: what happened, the decision to take and the emails drafted for it."
    />
  )
}
