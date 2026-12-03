import { Kpi } from '@indus/ops-ui/card'
import { PageHeader } from '@indus/ops-ui/shell'
import { Banner } from '@indus/ops-ui/status'
import { T6Compare } from '@indus/ops-ui/templates'
import { notFound } from 'next/navigation'
import MatchGrid from '../../../../../components/parts/MatchGrid'
import { requireOpsUser } from '../../../../../lib/access'
import { signInFor } from '../../../../../lib/page-access'
import { matchLinesToCatalogue } from '../../../../../server/parts/catalogue-match'

/**
 * Board 59 · Catalogue link (T6, S29-T06): an enquiry's lines matched to live website products, with KPI cards
 * (matched, to check below the threshold, no match, already linked; no stock claims anywhere) and the grid. The id is
 * the enquiry's id or ENQ ref.
 */
export default async function CatalogueMatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await requireOpsUser().catch(signInFor(`/parts/catalogue-match/${id}`))
  const v = await matchLinesToCatalogue(decodeURIComponent(id))
  if (!v) notFound()
  return (
    <div className="flex flex-col">
      <PageHeader crumb="Catalogue / Match lines" title={`${v.title} · ${v.lines.length} lines`} />
      {!v.available ? (
        <Banner tone="warn" title="Catalogue can’t be read right now.">
          Matches are saved when it is back.
        </Banner>
      ) : null}
      <div data-built="catalogue-match" className="px-io-page-x flex flex-col gap-4 pt-5 pb-7">
        <div className="grid grid-cols-4 gap-3">
          <Kpi label="Matched" value={v.kpis.matched} sub="To live SKUs" />
          <Kpi label="To check" value={v.kpis.toCheck} sub={`Below ${v.thresholdPct}%`} />
          <Kpi label="No match" value={v.kpis.noMatch} sub="Suggestion" />
          <Kpi label="Already linked" value={v.kpis.alreadyLinked} sub="Decided before" />
        </div>
        <T6Compare
          grid={
            <MatchGrid
              enquiryId={v.enquiryId}
              lines={v.lines}
              thresholdPct={v.thresholdPct}
              isOwner={user.role === 'owner'}
            />
          }
        />
      </div>
    </div>
  )
}
