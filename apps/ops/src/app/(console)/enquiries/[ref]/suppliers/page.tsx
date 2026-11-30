import { EmptyState } from '@indus/ops-ui/states'
import TradeGroupBoard from '../../../../../components/sourcing/TradeGroupBoard'
import { getSuppliersTab } from '../../../../../data/sourcing'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'

/**
 * Board 134 · Suppliers tab (T2; S12-T02/T03): the enquiry's lines in trade groups, one IH-RFQ ref each, with the
 * known suppliers proposed for each group, and the rail (refs, edit groups, reply-by, Draft N RFQs). Research for
 * a group with no known supplier (board 122, `?gap=`) arrives with S13.
 */
export default async function EnquiriesRefSuppliersPage({
  params,
}: {
  params: Promise<{ ref: string }>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/suppliers`))
  routeParam(enquiryRef, ref)
  const tab = await getSuppliersTab(ref, user)
  if (!tab)
    return (
      <div data-built="enquiry-suppliers">
        <EmptyState
          title="This enquiry has no lines on record"
          text="The sample record in this environment has no database row."
          align="left"
        />
      </div>
    )
  return <TradeGroupBoard tab={tab} />
}
