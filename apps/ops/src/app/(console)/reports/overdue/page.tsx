import {
  AGEING_BUCKETS,
  basisOf,
  bucketOf,
  OVERDUE_TYPE_LABEL,
  OVERDUE_TYPES,
  overdueKpis,
  ruleSentence,
  waitsOnMatrix,
  type AgeingBucket,
} from '@indus/ops-core'
import { Segmented } from '@indus/ops-ui/controls'
import { PageHeader } from '@indus/ops-ui/shell'
import { T1Index } from '@indus/ops-ui/templates'
import type { Route } from 'next'
import Link from 'next/link'
import { EmptyState } from '@indus/ops-ui/states'
import AgeingBars from '../../../../components/reports/AgeingBars'
import ExportButton from '../../../../components/reports/ExportButton'
import ReportStaleBanner from '../../../../components/reports/ReportStaleBanner'
import { personColumn } from '../../../../components/reports/format'
import OverdueKpis from '../../../../components/reports/OverdueKpis'
import OverdueTable from '../../../../components/reports/OverdueTable'
import WaitsOnHeatmap from '../../../../components/reports/WaitsOnHeatmap'
import {
  getOverdueReport,
  overdueParams,
  type OverdueScope,
} from '../../../../data/reports/overdue'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

/**
 * Board 53 · Overdue work (T1, S33-T02): what is late, how late and who it waits on. One read (two queries over
 * ops.report_overdue_item); the KPIs, heatmap and ageing are computed from the same items, so they always agree.
 * Everyone · Me are links (URL state). The page changes nothing except a call task from an overdue payment row.
 */
export default async function ReportsOverduePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireOpsUser().catch(signInFor('/reports/overdue'))
  const sp = await searchParams
  const p = overdueParams.parse({
    scope: one(sp.scope),
    type: one(sp.type),
    cursor: one(sp.cursor),
  })
  const r = await getOverdueReport({ ...p, user })
  const now = new Date(r.generatedAt)
  const kpis = overdueKpis(r.items, {
    now,
    deskMinutes: r.deskMinutes,
    handledToday: r.handledToday,
  })
  const people = [
    ...r.people.filter((u) => u.role === 'owner').slice(0, 1),
    ...r.people.filter((u) => u.role === 'helper').slice(0, 2),
  ]
  const matrix = waitsOnMatrix(
    r.items,
    OVERDUE_TYPES,
    people.map((u) => ({ id: u.id, label: personColumn(u.name, u.initials) }))
  )
  const ageing = Object.fromEntries(AGEING_BUCKETS.map((b) => [b, 0])) as Record<
    AgeingBucket,
    number
  >
  for (const i of r.items)
    ageing[bucketOf(i.overdueMinutes, basisOf(i.itemType), r.deskMinutes)] += 1
  const href = (o: { scope?: OverdueScope; cursor?: string }) => {
    const q = new URLSearchParams()
    const scope = o.scope ?? p.scope
    if (scope === 'me') q.set('scope', 'me')
    if (p.type) q.set('type', p.type)
    if (o.cursor) q.set('cursor', o.cursor)
    const s = q.toString()
    return (s ? `/reports/overdue?${s}` : '/reports/overdue') as Route
  }
  return (
    <T1Index
      header={
        <PageHeader
          crumb="Reports"
          title="Overdue work"
          actions={
            <span className="flex items-center gap-3">
              <Segmented
                aria-label="Whose work"
                value={p.scope}
                options={[
                  { value: 'everyone', label: 'Everyone' },
                  { value: 'me', label: 'Me' },
                ]}
                hrefFor={(v) => href({ scope: v })}
              />
              <ExportButton
                request={{ report: 'overdue', scope: p.scope, ...(p.type ? { type: p.type } : {}) }}
              />
            </span>
          }
        />
      }
    >
      <div data-built="reports-overdue" className="flex flex-col gap-4">
        <ReportStaleBanner freshness={r.freshness} />
        {r.items.length === 0 ? (
          // Copy lives here until S35-T02 moves report copy into the help content.
          <EmptyState
            positive
            title="Nothing is overdue"
            text="Everything is within its time. New items appear here when a reply, quotation, call-back or invoice runs late."
            actions={
              <Link href="/today" className="text-io-accent io-focus rounded-io-tag text-[12.5px]">
                Go to Today
              </Link>
            }
          />
        ) : (
          <>
            <OverdueKpis kpis={kpis} currency={r.fx.currency} slaTargetPct={r.slaTargetPct} />
            <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] items-start gap-4">
              <WaitsOnHeatmap
                columns={[...people.map((u) => personColumn(u.name, u.initials)), 'Assistant']}
                rows={matrix.rows.map((row) => ({
                  key: row.type,
                  label: OVERDUE_TYPE_LABEL[row.type],
                  values: row.values,
                  total: row.total,
                }))}
                totals={matrix.totals}
                total={matrix.total}
              />
              <AgeingBars
                counts={ageing}
                rule={ruleSentence(r.sla)}
                settingsHref={user.role === 'owner' ? ('/settings#reports' as Route) : null}
              />
            </div>
            <OverdueTable
              rows={r.rows}
              currency={r.fx.currency}
              deskMinutes={r.deskMinutes}
              floorPct={r.floorPct}
              marginsHidden={r.marginsHidden}
            />
            <div className="flex items-center justify-between gap-3 text-[12.5px]">
              <span className="text-io-ink-3">
                {r.fx.currency !== 'AED' && r.fx.rateDate
                  ? `${r.fx.currency} at ${r.fx.rateToAed} AED on ${r.fx.rateDate}; book values in AED.`
                  : 'Values in AED.'}
              </span>
              <span className="flex gap-3">
                {p.cursor ? (
                  <Link href={href({})} className="text-io-accent io-focus rounded-io-tag">
                    First page
                  </Link>
                ) : null}
                {r.nextCursor ? (
                  <Link
                    href={href({ cursor: r.nextCursor })}
                    className="text-io-accent io-focus rounded-io-tag"
                  >
                    Next 50
                  </Link>
                ) : null}
              </span>
            </div>
          </>
        )}
      </div>
    </T1Index>
  )
}
