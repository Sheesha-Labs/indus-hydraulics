import { notFound } from 'next/navigation'
import RecipientChasePage from '../../../../../../../components/sourcing/RecipientChasePage'
import { getRecipientDetail } from '../../../../../../../data/chasing'
import { requireOpsUser } from '../../../../../../../lib/access'
import { signInFor } from '../../../../../../../lib/page-access'
import { requestTime } from '../../../../../../../lib/request-time'
import {
  enquiryRef,
  recordId,
  rfqRef as rfqRefParam,
  routeParam,
} from '../../../../../../../lib/route-params'

/** Board 138 · one supplier on one IH-RFQ: the chasing timeline, the last chaser, the rule and the next step (S14-T02). */
export default async function EnquiriesRefRfqsRfqRefSupplierPage({
  params,
}: {
  params: Promise<{ ref: string; rfqRef: string; supplierId: string }>
}) {
  const { ref, rfqRef, supplierId } = await params
  const user = await requireOpsUser().catch(
    signInFor(`/enquiries/${ref}/rfqs/${rfqRef}/${supplierId}`)
  )
  routeParam(enquiryRef, ref)
  routeParam(rfqRefParam, rfqRef)
  routeParam(recordId, supplierId)
  const d = await getRecipientDetail(
    ref.toUpperCase(),
    rfqRef.toUpperCase(),
    supplierId,
    user,
    requestTime()
  )
  if (!d) notFound()
  return <RecipientChasePage d={d} />
}
