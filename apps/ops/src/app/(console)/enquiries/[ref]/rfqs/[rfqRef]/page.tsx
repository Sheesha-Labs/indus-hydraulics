import { notFound } from 'next/navigation'
import RfqDraftPage from '../../../../../../components/sourcing/RfqDraftPage'
import { getRfqDraftView } from '../../../../../../data/rfq-draft'
import { requireOpsUser } from '../../../../../../lib/access'
import { signInFor } from '../../../../../../lib/page-access'
import { enquiryRef, rfqRef as rfqRefParam, routeParam } from '../../../../../../lib/route-params'

/**
 * One IH-RFQ group (T2; S12-T04/T05). `?supplier=<companyId>` is board 135 (that supplier's draft, exactly as it
 * will go); `?view=plan` is board 136 (the send plan); the default is board 63 (the A4 RFQ preview with the
 * identifier panel). Each view draws its own frame (the cockpit leaves rfqs/[rfqRef] bare).
 */
export default async function EnquiriesRefRfqsRfqRefPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string; rfqRef: string }>
  searchParams: Promise<{ supplier?: string; view?: string }>
}) {
  const { ref, rfqRef } = await params
  const sp = await searchParams
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/rfqs/${rfqRef}`))
  routeParam(enquiryRef, ref)
  routeParam(rfqRefParam, rfqRef)
  const supplier = typeof sp.supplier === 'string' && /^[0-9a-f-]{36}$/i.test(sp.supplier) ? sp.supplier : null
  const view = await getRfqDraftView(ref, rfqRef, supplier, user)
  if (!view) notFound()
  return <RfqDraftPage view={view} />
}
