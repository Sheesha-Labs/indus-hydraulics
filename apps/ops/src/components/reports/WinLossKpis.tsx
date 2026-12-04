import type { WinLossKpis as Kpis } from '@indus/ops-core'
import { Kpi } from '@indus/ops-ui/card'
import { reportMoney } from './format'

const pct = (n: number | null, dp = 0) =>
  n === null ? '—' : `${n < 0 ? '−' : ''}${Math.abs(n).toFixed(dp)}%`

/** Board 54 KPI row. */
export default function WinLossKpis({
  k,
  currency,
  range,
}: {
  k: Kpis
  currency: string
  range: string
}) {
  return (
    <div data-part="winloss-kpis" className="grid grid-cols-5 gap-4">
      <Kpi label="Quotations decided" value={k.decided} sub={range} />
      <Kpi
        label="Win rate · count"
        value={pct(k.winRatePct)}
        sub={`${k.won} won · ${k.lost} lost · ${k.lapsed} lapsed`}
      />
      <Kpi
        label="Win rate · value"
        value={pct(k.valueRatePct)}
        sub={`${reportMoney(currency, k.wonValue, true)} of ${reportMoney(currency, k.decidedValue, true).replace(`${currency} `, '')}`}
      />
      <Kpi
        label="Average price gap when lost"
        value={pct(k.avgGapPct, 1)}
        sub={`${k.gapCount} enquir${k.gapCount === 1 ? 'y' : 'ies'} with a known price`}
      />
      <Kpi
        label="Median time to quote"
        value={k.medianDays === null ? '—' : `${k.medianDays.toFixed(1)} days`}
        sub={`Won ${k.medianWon?.toFixed(1) ?? '—'} · lost ${k.medianLost?.toFixed(1) ?? '—'}`}
      />
    </div>
  )
}
