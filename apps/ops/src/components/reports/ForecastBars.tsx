import { ChartFigure } from '@indus/ops-ui/chart'
import { reportMoney } from './format'

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' })
const label = (m: string | null) =>
  m ? MONTH.format(new Date(`${m}-01T00:00:00Z`)) : 'No month set'
const k = (n: number) => Math.round(n / 1000)

/** Board 55 "Forecast · expected PO month": weighted (dark) inside open (light) per month, in thousands. */
export default function ForecastBars({
  months,
  currency,
}: {
  months: ReadonlyArray<{ month: string | null; weighted: number; open: number }>
  currency: string
}) {
  const max = Math.max(1, ...months.map((m) => m.open))
  return (
    <ChartFigure
      title={`Forecast · expected PO month · ${currency} k`}
      table={{
        head: ['Month', 'Weighted', 'Open'],
        rows: months.map((m) => ({
          key: m.month ?? 'none',
          cells: [label(m.month), reportMoney(currency, m.weighted), reportMoney(currency, m.open)],
        })),
      }}
    >
      <div
        aria-hidden="true"
        className="border-io-line flex h-[210px] items-end justify-around gap-4 border-b px-4"
      >
        {months.map((m) => (
          <div
            key={m.month ?? 'none'}
            className="flex h-full w-14 flex-col items-center justify-end gap-1"
          >
            <span className="text-[12px] tabular-nums">{k(m.weighted)}</span>
            <svg className="block w-full" height={Math.max(2, (m.open / max) * 170)}>
              <rect
                width="100%"
                height="100%"
                className="fill-io-accent-tint stroke-io-accent-line"
              />
              <rect
                y={`${100 - (m.open > 0 ? (m.weighted / m.open) * 100 : 0)}%`}
                width="100%"
                height={`${m.open > 0 ? (m.weighted / m.open) * 100 : 0}%`}
                className="fill-io-accent"
              />
            </svg>
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="text-io-ink-2 flex justify-around gap-4 px-4 text-[12px]">
        {months.map((m) => (
          <span key={m.month ?? 'none'} className="w-24 text-center tabular-nums">
            {label(m.month)} · {k(m.open)} open
          </span>
        ))}
      </div>
    </ChartFigure>
  )
}
