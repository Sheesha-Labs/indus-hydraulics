import { EmptyState } from '@indus/ops-ui/states'
import RfqTracker from '../../../../../components/sourcing/RfqTracker'
import { getRfqTracker, trackerFilterSchema } from '../../../../../data/rfq-tracker'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 137 · RFQs tab (T2; S12-T07): every supplier on every RFQ of the enquiry with its status, lines quoted,
 * reply-by, chasers and last message; filter chips in the URL (`?filter=needs-you|waiting|quoted`). A row opens
 * the supplier's thread in Mail.
 */
export default async function EnquiriesRefRfqsPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<{ filter?: string }>
}) {
  const { ref } = await params
  await requireOpsUser().catch(signInFor(`/enquiries/${ref}/rfqs`))
  routeParam(enquiryRef, ref)
  const filter = trackerFilterSchema.parse((await searchParams).filter)
  const tracker = await getRfqTracker(ref, filter)
  if (!tracker)
    return (
      <div data-built="enquiry-rfqs">
        <EmptyState
          title="This enquiry has no RFQs on record"
          text="The sample record in this environment has no database row."
          align="left"
        />
      </div>
    )
  return <RfqTracker tracker={tracker} />
}
