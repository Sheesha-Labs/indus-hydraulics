import { EmptyState } from '@indus/ops-ui/states'
import CoverageBoard from '../../../../../components/sourcing/CoverageBoard'
import TradeGroupBoard from '../../../../../components/sourcing/TradeGroupBoard'
import { getCoverage } from '../../../../../data/research'
import { getSuppliersTab } from '../../../../../data/sourcing'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { enquiryRef, routeParam } from '../../../../../lib/route-params'
import ListEmpty from '../../../../../components/states/ListEmpty'

/**
 * Board 134 · Suppliers tab (T2; S12-T02/T03): the enquiry's lines in trade groups, one IH-RFQ ref each, with the
 * known suppliers proposed for each group, and the rail (refs, edit groups, reply-by, Draft N RFQs). Research for
 * a group with no known supplier is board 122 (`?gap=all` or `?gap=<tradeGroupId>`, S13-T03): coverage by known
 * suppliers and the discovery panel.
 */
export default async function EnquiriesRefSuppliersPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string }>
  searchParams: Promise<{ gap?: string | string[] }>
}) {
  const { ref } = await params
  const user = await requireOpsUser().catch(signInFor(`/enquiries/${ref}/suppliers`))
  routeParam(enquiryRef, ref)
  const gapParam = (await searchParams).gap
  const gap =
    typeof gapParam === 'string' && /^(all|[0-9a-f-]{36})$/.test(gapParam) ? gapParam : null
  if (gap) {
    const view = await getCoverage(ref, gap, user)
    if (view) return <CoverageBoard view={view} />
  }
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
  if (!tab.groups.length && !tab.ungrouped.length)
    return (
      <div data-built="enquiry-suppliers">
        <ListEmpty k="enquiry_suppliers" vars={{ ref }} />
      </div>
    )
  return <TradeGroupBoard tab={tab} />
}
