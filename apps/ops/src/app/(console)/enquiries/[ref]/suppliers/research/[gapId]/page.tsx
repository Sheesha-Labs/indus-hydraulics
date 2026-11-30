import { PageHeader } from '@indus/ops-ui/shell'
import { EmptyState } from '@indus/ops-ui/states'
import CandidatesPage from '../../../../../../../components/sourcing/CandidatesPage'
import ResearchRunPage from '../../../../../../../components/sourcing/ResearchRunPage'
import {
  CANDIDATE_FILTERS,
  getCandidates,
  getResearchRun,
  type CandidateFilters,
} from '../../../../../../../data/research'
import { requireOpsUser } from '../../../../../../../lib/access'
import { signInFor } from '../../../../../../../lib/page-access'
import { enquiryRef, recordId, routeParam } from '../../../../../../../lib/route-params'

/**
 * Boards 123–124 · one research run (S13-T04/T05). The segment is the research run id. Without `?group=` it is the
 * run in progress (123): brief, regions, cost, candidates as they land; with `?group=<tradeGroupId>` it is that
 * group's candidates (124). A run that is not on this enquiry reads "not on record" in its own frame.
 */
export default async function EnquiriesRefSuppliersResearchGapIdPage({
  params,
  searchParams,
}: {
  params: Promise<{ ref: string; gapId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { ref, gapId } = await params
  const user = await requireOpsUser().catch(
    signInFor(`/enquiries/${ref}/suppliers/research/${gapId}`)
  )
  routeParam(enquiryRef, ref)
  routeParam(recordId, gapId)
  const sp = await searchParams
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined)
  const group = one('group')
  if (group && /^[0-9a-f-]{36}$/.test(group)) {
    const pick = <T extends readonly string[]>(
      list: T,
      v: string | undefined,
      d: T[number]
    ): T[number] => (v && (list as readonly string[]).includes(v) ? (v as T[number]) : d)
    const filters: CandidateFilters = {
      region: pick(CANDIDATE_FILTERS.region, one('region'), 'all'),
      type: pick(CANDIDATE_FILTERS.type, one('type'), 'all'),
      risk: pick(CANDIDATE_FILTERS.risk, one('risk'), 'any'),
      verifiedOnly: one('verified') === '1',
    }
    const candidates = await getCandidates(ref, gapId, group, filters, user)
    if (candidates) return <CandidatesPage view={candidates} />
  }
  const view = await getResearchRun(ref, gapId, user)
  if (!view)
    return (
      <div data-template="T2" data-built="research-run" className="flex min-h-0 flex-1 flex-col">
        <div className="border-io-line bg-io-card border-b px-6 py-3">
          <PageHeader crumb={`Enquiries / ${ref} / Suppliers`} title="Finding suppliers" />
        </div>
        <div className="px-6 py-5">
          <EmptyState
            title="This search is not on record"
            text="It may belong to another enquiry, or the sample record in this environment has no database row."
            align="left"
          />
        </div>
      </div>
    )
  return <ResearchRunPage view={view} />
}
