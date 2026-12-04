import type { WinLossCategoryRow } from '@indus/ops-core'
import { ProgressBar } from '@indus/ops-ui/status'
import type { ReactNode } from 'react'
import { reportMoney } from './format'

/** Board 54 "By category": win rate (bar), quotes and won value per trade, then the insight note. */
export default function CategoryTable({
  rows,
  currency,
  note,
}: {
  rows: readonly WinLossCategoryRow[]
  currency: string
  note: ReactNode
}) {
  return (
    <section className="rounded-io-card border-io-line bg-io-card flex flex-col gap-3 border px-[18px] py-4">
      <span className="io-eyebrow">By category</span>
      <table className="w-full border-collapse text-[12.5px]">
        <caption className="sr-only">Win rate by category</caption>
        <thead>
          <tr className="text-io-ink-3 text-left text-[10.5px] tracking-[0.08em] uppercase">
            <th scope="col" className="w-[160px] py-1 font-normal">
              Category
            </th>
            <th scope="col" className="py-1 font-normal">
              Win rate
            </th>
            <th scope="col" className="w-[60px] py-1 text-right font-normal">
              Quotes
            </th>
            <th scope="col" className="w-[70px] py-1 text-right font-normal">
              Won
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.tradeId}>
              <th scope="row" className="py-1.5 text-left font-normal">
                {r.name}
              </th>
              <td className="py-1.5 pr-4">
                {r.winRatePct === null ? (
                  <span className="text-io-ink-3">—</span>
                ) : (
                  <span className="grid grid-cols-[minmax(0,1fr)_44px] items-center gap-3">
                    <ProgressBar
                      value={r.won}
                      total={Math.max(1, r.decided)}
                      valueText={`${Math.round(r.winRatePct)}%`}
                    />
                    <span className="text-right tabular-nums">{Math.round(r.winRatePct)}%</span>
                  </span>
                )}
              </td>
              <td className="py-1.5 text-right tabular-nums">{r.quotes}</td>
              <td className="py-1.5 text-right tabular-nums">
                {reportMoney(currency, r.wonValue, true).replace(`${currency} `, '')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {note}
    </section>
  )
}
