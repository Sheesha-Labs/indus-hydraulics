import { Kpi } from '@indus/ops-ui/card'
import type { OverdueKpis as Kpis } from '@indus/ops-core'
import { reportMoney } from './format'

interface Props {
  kpis: Kpis
  currency: string
  slaTargetPct: number
}

/** Board 53 KPI row: count, oldest, value at risk, overdue receivables, within SLA today. */
export default function OverdueKpis({ kpis, currency, slaTargetPct }: Props) {
  return (
    <div data-part="overdue-kpis" className="grid grid-cols-5 gap-4">
      <Kpi label="Overdue items" value={kpis.count} sub={`+${kpis.sinceMonday} since Monday`} />
      <Kpi
        label="Oldest"
        value={kpis.oldest?.text ?? '—'}
        sub={kpis.oldest?.ref ?? 'Nothing overdue'}
      />
      <Kpi
        label="Value at risk"
        value={reportMoney(currency, kpis.valueAtRisk, true)}
        sub="Quotes and invoices"
      />
      <Kpi
        label="Overdue receivables"
        value={reportMoney(currency, kpis.receivables.total)}
        sub={`${kpis.receivables.count} invoice${kpis.receivables.count === 1 ? '' : 's'}`}
      />
      <Kpi
        label="Within SLA today"
        value={kpis.withinSlaPct === null ? '—' : `${kpis.withinSlaPct}%`}
        sub={`Target ${slaTargetPct}%`}
        {...(kpis.withinSlaPct !== null && kpis.withinSlaPct < slaTargetPct
          ? { direction: 'dn' as const, directionText: 'Below target' }
          : {})}
      />
    </div>
  )
}
