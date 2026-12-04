import { Kpi } from '@indus/ops-ui/card'
import { reportMoney } from './format'

/** Board 55 KPI row; the margin KPI says when margins are hidden for the viewer's role. */
export default function PipelineKpis(p: {
  currency: string
  open: number
  count: number
  weighted: number
  quoted: number
  quotedCount: number
  marginPct: number | null
  marginDeltaPt: number | null
  belowFloor: number | null
  marginsHidden: boolean
}) {
  return (
    <div data-part="pipeline-kpis" className="grid grid-cols-5 gap-4">
      <Kpi
        label="Open pipeline"
        value={reportMoney(p.currency, p.open, true)}
        sub={`${p.count} enquiries`}
      />
      <Kpi
        label="Weighted"
        value={reportMoney(p.currency, p.weighted, true)}
        sub="Stage probability"
      />
      <Kpi
        label="Quoted, awaiting PO"
        value={reportMoney(p.currency, p.quoted, true)}
        sub={`${p.quotedCount} quotations`}
      />
      {p.marginsHidden ? (
        <Kpi label="Average margin · quoted" value="—" sub="Margins are hidden for your role" />
      ) : (
        <Kpi
          label="Average margin · quoted"
          value={p.marginPct === null ? '—' : `${p.marginPct.toFixed(1)}%`}
          sub={
            p.marginDeltaPt === null
              ? 'No quotations last month'
              : `${p.marginDeltaPt < 0 ? '−' : '+'}${Math.abs(p.marginDeltaPt).toFixed(1)} pt vs last month`
          }
          {...(p.marginDeltaPt !== null && p.marginDeltaPt !== 0
            ? { direction: p.marginDeltaPt > 0 ? ('up' as const) : ('dn' as const) }
            : {})}
        />
      )}
      <Kpi
        label="Below-floor approvals"
        value={p.marginsHidden || p.belowFloor === null ? '—' : p.belowFloor}
        sub="This quarter"
      />
    </div>
  )
}
