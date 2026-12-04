import {
  buildWinLossFacts,
  categoryRows,
  clientRows,
  lossReasons,
  PERIOD_LABEL,
  winLossKpis,
  type ReportPeriod,
} from '@indus/ops-core'
import { Segmented } from '@indus/ops-ui/controls'
import { PageHeader } from '@indus/ops-ui/shell'
import { T1Index } from '@indus/ops-ui/templates'
import type { Route } from 'next'
import CategoryTable from '../../../../components/reports/CategoryTable'
import ExportButton from '../../../../components/reports/ExportButton'
import ClientTable from '../../../../components/reports/ClientTable'
import InsightNote from '../../../../components/reports/InsightNote'
import LossReasons from '../../../../components/reports/LossReasons'
import WinLossKpis from '../../../../components/reports/WinLossKpis'
import { noteFor } from '../../../../data/reports/notes'
import { getWinLossReport, winLossParams } from '../../../../data/reports/winloss'
import { requireOpsUser } from '../../../../lib/access'
import { signInFor } from '../../../../lib/page-access'
import ListEmpty from '../../../../components/states/ListEmpty'

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
const MONTH = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', month: 'short' })
const MONTH_YEAR = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  month: 'short',
  year: 'numeric',
})
const PERIODS: readonly ReportPeriod[] = ['quarter', '6m', '12m']
/** Fewer decided or open records than this: the report has nothing to say yet (board 225). */
const MIN_RECORDS = 10

/**
 * Board 54 · Win & loss (T1, S33-T03): outcomes by reason, category and client, and how far off the price was. One
 * read (two queries) gives the rows, the per-trade sums and the stored insight note; the KPIs, bars and tables are
 * computed from the rows, and the note narrates facts computed by code (each insight opens Why?).
 */
export default async function ReportsWinlossPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const user = await requireOpsUser().catch(signInFor('/reports/winloss'))
  const p = winLossParams.parse({ period: one((await searchParams).period) })
  const r = await getWinLossReport({ period: p.period, user })
  const currency = r.fx.currency
  const facts = buildWinLossFacts({
    rows: r.enquiries,
    trades: r.trades,
    currency,
    marginsVisible: !r.marginsHidden,
  })
  const note = await noteFor({
    report: 'winloss',
    periodKey: p.period,
    scopeKey: r.scopeKey,
    facts,
    stored: r.note,
  })
  const isCategory = (ids: readonly string[]) => ids.some((id) => id.startsWith('category.'))
  const items = note.status === 'ready' ? note.items : []
  const k = winLossKpis(r.enquiries)
  const range = `${MONTH.format(new Date(r.from))} – ${MONTH_YEAR.format(new Date(r.generatedAt))}`
  return (
    <T1Index
      header={
        <PageHeader
          crumb="Reports"
          title="Win & loss"
          actions={
            <span className="flex items-center gap-3">
              <Segmented
                aria-label="Period"
                value={p.period}
                options={PERIODS.map((v) => ({ value: v, label: PERIOD_LABEL[v] }))}
                hrefFor={(v) => `/reports/winloss?period=${v}` as Route}
              />
              <ExportButton request={{ report: 'winloss', period: p.period }} />
            </span>
          }
        />
      }
    >
      <div data-built="reports-winloss" className="flex flex-col gap-4">
        {r.enquiries.length < MIN_RECORDS ? (
          <ListEmpty k="reports" />
        ) : (
          <>
            <WinLossKpis k={k} currency={currency} range={range} />
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-start gap-4">
              <LossReasons
                reasons={lossReasons(r.enquiries)}
                note={
                  <InsightNote
                    items={items.filter((i) => !isCategory(i.factIds))}
                    {...(note.status === 'preparing' ? { fallback: note.fallback } : {})}
                  />
                }
              />
              <CategoryTable
                rows={categoryRows(r.trades)}
                currency={currency}
                note={<InsightNote items={items.filter((i) => isCategory(i.factIds))} />}
              />
            </div>
            <ClientTable rows={clientRows(r.enquiries)} currency={currency} />
          </>
        )}
      </div>
    </T1Index>
  )
}
