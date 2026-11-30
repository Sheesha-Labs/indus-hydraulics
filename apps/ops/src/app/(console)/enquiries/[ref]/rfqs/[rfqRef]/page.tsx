import { EmptyState } from '@indus/ops-ui/states'
import { T2Record } from '@indus/ops-ui/templates'
import { notFound } from 'next/navigation'
import StateRecordHeader, {
  RecordStrip,
} from '../../../../../../components/record/StateRecordHeader'
import RfqDraftPage from '../../../../../../components/sourcing/RfqDraftPage'
import RfqPreviewPage from '../../../../../../components/sourcing/RfqPreviewPage'
import SendPlanPage from '../../../../../../components/sourcing/SendPlanPage'
import { getRecordHeaderState } from '../../../../../../data/cockpit'
import { getRfqPreview } from '../../../../../../data/rfq-preview'
import { getRfqPlanView } from '../../../../../../data/rfq-plan'
import { getRfqDraftView } from '../../../../../../data/rfq-draft'
import { requireOpsUser } from '../../../../../../lib/access'
import { signInFor } from '../../../../../../lib/page-access'
import { enquiryRef, rfqRef as rfqRefParam, routeParam } from '../../../../../../lib/route-params'

/**
 * One IH-RFQ group (T2; S12-T04/T05). `?supplier=<companyId>` is board 135 (that supplier's draft, exactly as it
 * will go); `?view=plan` is board 136 (the send plan); the default is board 63 (the A4 RFQ preview with the
 * identifier panel). Each view draws its own frame (the cockpit leaves rfqs/[rfqRef] bare). An RFQ that is not on
 * record under a record that is (the S02 sample outside production) still draws the frame, with an empty state.
 */
async function notOnRecord(ref: string, rfqRef: string) {
  const state = await getRecordHeaderState('enquiry', ref)
  if (!state) notFound()
  return (
    <T2Record header={<StateRecordHeader state={state} />} strip={<RecordStrip state={state} />}>
      <div data-built="rfq-preview">
        <EmptyState
          title={`${rfqRef} is not on record`}
          text="This RFQ has no database row in this environment."
          align="left"
        />
      </div>
    </T2Record>
  )
}

export default async function EnquiriesRefRfqsRfqRefPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string; rfqRef: string }>
  searchParams: Promise<{ supplier?: string; view?: string; preview?: string }>
}) {
  const { ref, rfqRef } = await params
  const sp = await searchParams
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/rfqs/${rfqRef}`))
  routeParam(enquiryRef, ref)
  routeParam(rfqRefParam, rfqRef)
  if (sp.view === 'plan') {
    const plan = await getRfqPlanView(ref, rfqRef, user)
    if (!plan) return notOnRecord(ref, rfqRef)
    return <SendPlanPage view={plan} />
  }
  const uuid = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v) ? v : null)
  const supplier = uuid(sp.supplier)
  if (supplier) {
    const view = await getRfqDraftView(ref, rfqRef, supplier, user)
    if (!view) return notOnRecord(ref, rfqRef)
    return <RfqDraftPage view={view} />
  }
  const preview = await getRfqPreview(ref, rfqRef, uuid(sp.preview), user)
  if (!preview) return notOnRecord(ref, rfqRef)
  return <RfqPreviewPage p={preview} />
}
