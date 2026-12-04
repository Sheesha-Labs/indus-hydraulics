import { EmptyState } from '@indus/ops-ui/states'
import ChasingTable from '../../../../../components/sourcing/ChasingTable'
import RfqTracker from '../../../../../components/sourcing/RfqTracker'
import { getChasing } from '../../../../../data/chasing'
import { getRfqStates } from '../../../../../data/rfq-states'
import RfqStateBanners from '../../../../../components/sourcing/RfqStateBanners'
import { getRfqTracker, trackerFilterSchema } from '../../../../../data/rfq-tracker'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'
import ListEmpty from '../../../../../components/states/ListEmpty'

/**
 * Board 137 · RFQs tab (T2; S12-T07): every supplier on every RFQ of the enquiry with its status, lines quoted,
 * reply-by, chasers and last message; filter chips in the URL (`?filter=needs-you|waiting|quoted`). A row opens
 * the supplier's thread in Mail. `?view=chasing` is board 138's Chasing view (S14-T02): who is being chased, the
 * next chaser in their zone, and the chaser cards waiting, approvable together.
 */
export default async function EnquiriesRefRfqsPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<{ filter?: string; view?: string }>
}) {
  const { ref } = await params
  await requireOpsUser().catch(signInFor(`/enquiries/${ref}/rfqs`))
  routeParam(enquiryRef, ref)
  const sp = await searchParams
  const filter = trackerFilterSchema.parse(sp.filter)
  const [tracker, chasing] = await Promise.all([
    getRfqTracker(ref, filter),
    sp.view === 'chasing' ? getChasing(ref.toUpperCase()) : null,
  ])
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
  if (!tracker.total && sp.view !== 'chasing')
    return (
      <div data-built="enquiry-rfqs">
        <ListEmpty k="enquiry_rfqs" vars={{ ref }} />
      </div>
    )
  const states = await getRfqStates(tracker.enquiryId)
  return (
    <RfqTracker
      tracker={tracker}
      view={sp.view === 'chasing' ? 'chasing' : 'tracker'}
      banners={<RfqStateBanners s={states} enquiryRef={tracker.enquiryRef} />}
    >
      {chasing ? <ChasingTable view={chasing} /> : null}
    </RfqTracker>
  )
}
