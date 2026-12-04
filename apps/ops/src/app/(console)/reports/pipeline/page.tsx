import { averageMargin, forecastByMonth, stageRows, trend12 } from '@indus/ops-core'
import { Note } from '@indus/ops-ui/card'
import { TrendChart } from '@indus/ops-ui/chart'
import { Segmented } from '@indus/ops-ui/controls'
import { PageHeader } from '@indus/ops-ui/shell'
import { T1Index } from '@indus/ops-ui/templates'
import type { Route } from 'next'
import ExportButton from '../../../../components/reports/ExportButton'
import ForecastBars from '../../../../components/reports/ForecastBars'
import InsightNote from '../../../../components/reports/InsightNote'
import MarginByCategory from '../../../../components/reports/MarginByCategory'
import PipelineKpis from '../../../../components/reports/PipelineKpis'
import StageBars from '../../../../components/reports/StageBars'
import { noteFor } from '../../../../data/reports/notes'
import {
  getPipelineReport,
  pipelineParams,
  type PipelineOwner,
} from '../../../../data/reports/pipeline'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'
import { pipelineFacts } from '../../../../server/reports/pipeline-facts'
import ListEmpty from '../../../../components/states/ListEmpty'

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
/** Fewer open enquiries than this: the report has nothing to say yet (board 225). */
const MIN_RECORDS = 10
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' })
const MONTH_YY = new Intl.DateTimeFormat('en-GB', {
  month: 'short',
  year: '2-digit',
  timeZone: 'UTC',
})
const dubaiMonth = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
  }).format(d)

/**
 * Board 55 · Pipeline & margin (T1, S33-T04): open value by stage with the weighted value (probabilities from
 * Settings; a quotation's own probability overrides its stage), a weighted forecast by expected PO month, the
 * average margin on quotations sent over twelve months against the floor and default, and margin by category with
 * an insight note. A Helper without margins gets no margin figure at all (absent from the payload).
 */
export default async function ReportsPipelinePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireOpsUser().catch(signInFor('/reports/pipeline'))
  const p = pipelineParams.parse({ owner: one((await searchParams).owner) })
  const r = await getPipelineReport({ owner: p.owner, user })
  const currency = r.fx.currency
  const month = dubaiMonth(new Date(r.generatedAt))
  const rows = r.enquiries
  const stages = stageRows(rows, r.stageProbabilities)
  const trend = r.margins ? trend12(r.margins.months, month) : []
  const thisMonth = trend.at(-1)?.marginPct ?? null
  const lastMonth = trend.at(-2)?.marginPct ?? null
  const note = await noteFor({
    report: 'pipeline',
    periodKey: p.owner,
    scopeKey: r.scopeKey,
    facts: pipelineFacts(r),
    stored: r.note,
  })
  const label = (role: 'owner' | 'helper') =>
    r.people.find((u) => u.role === role)?.name ?? (role === 'owner' ? 'Owner' : 'Helper')
  const owners: PipelineOwner[] = ['all', 'owner', 'helper']
  const hidden = <Note tone="plain">Margins are hidden for your role</Note>
  return (
    <T1Index
      header={
        <PageHeader
          crumb="Reports"
          title="Pipeline & margin"
          actions={
            <span className="flex items-center gap-3">
              <Segmented
                aria-label="Whose pipeline"
                value={p.owner}
                options={owners.map((o) => ({ value: o, label: o === 'all' ? 'All' : label(o) }))}
                hrefFor={(o) =>
                  (o === 'all' ? '/reports/pipeline' : `/reports/pipeline?owner=${o}`) as Route
                }
              />
              <ExportButton request={{ report: 'pipeline', owner: p.owner }} />
            </span>
          }
        />
      }
    >
      <div data-built="reports-pipeline" className="flex flex-col gap-4">
        {rows.length < MIN_RECORDS ? (
          <ListEmpty k="reports" />
        ) : (
          <>
            <PipelineKpis
              currency={currency}
              open={rows.reduce((s, x) => s + x.value, 0)}
              count={rows.length}
              weighted={rows.reduce((s, x) => s + x.weighted, 0)}
              quoted={rows.filter((x) => x.quotedAwaitingPo).reduce((s, x) => s + x.value, 0)}
              quotedCount={rows.filter((x) => x.quotedAwaitingPo).length}
              marginPct={thisMonth}
              marginDeltaPt={
                thisMonth !== null && lastMonth !== null
                  ? Math.round((thisMonth - lastMonth) * 10) / 10
                  : null
              }
              belowFloor={r.margins?.belowFloorThisQuarter ?? null}
              marginsHidden={r.marginsHidden}
            />
            <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-start gap-4">
              <StageBars
                rows={stages}
                currency={currency}
                ownProbability={rows.filter((x) => x.quotationProbabilityPct !== null).length}
                settingsHref={user.role === 'owner' ? ('/settings#reports' as Route) : null}
              />
              <ForecastBars months={forecastByMonth(rows, month)} currency={currency} />
            </div>
            <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] items-start gap-4">
              {r.margins ? (
                <TrendChart
                  title="Average margin on quotations sent · 12 months"
                  x={trend.map((t, i) =>
                    (i === 0 || i === 11 ? MONTH_YY : MONTH).format(
                      new Date(`${t.month}-01T00:00:00Z`)
                    )
                  )}
                  series={[
                    {
                      key: 'margin',
                      label: 'Average margin',
                      tone: 'acc',
                      values: trend.map((t) => t.marginPct),
                    },
                    {
                      key: 'default',
                      label: `Default ${r.defaultMarginPct}%`,
                      tone: 'n',
                      dashed: true,
                      values: trend.map(() => r.defaultMarginPct),
                    },
                    {
                      key: 'floor',
                      label: `Floor ${r.floorPct}%`,
                      tone: 'bad',
                      dashed: true,
                      values: trend.map(() => r.floorPct),
                    },
                  ]}
                  format={(v) => `${v.toFixed(1)}%`}
                />
              ) : (
                <section className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4">
                  <span className="io-eyebrow">Average margin on quotations sent · 12 months</span>
                  {hidden}
                </section>
              )}
              {r.margins ? (
                <MarginByCategory
                  rows={r.margins.trades
                    .filter((t) => t.sell > 0)
                    .map((t) => ({
                      key: t.tradeId ?? 'none',
                      name: t.tradeName ?? 'Uncategorised',
                      marginPct: averageMargin([t]) ?? 0,
                    }))
                    .sort((a, b) => b.marginPct - a.marginPct)}
                  floorPct={r.floorPct}
                  defaultPct={r.defaultMarginPct}
                  note={
                    <InsightNote
                      items={note.status === 'ready' ? note.items : []}
                      {...(note.status === 'preparing' ? { fallback: note.fallback } : {})}
                    />
                  }
                />
              ) : (
                <section className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4">
                  <span className="io-eyebrow">Margin by category · quoted</span>
                  {hidden}
                </section>
              )}
            </div>
            <p className="text-io-ink-3 m-0 text-[12px]">
              {r.fx.currency !== 'AED' && r.fx.rateDate
                ? `${r.fx.currency} at ${r.fx.rateToAed} AED on ${r.fx.rateDate}; book values are in AED.`
                : 'Values in AED.'}
            </p>
          </>
        )}
      </div>
    </T1Index>
  )
}
