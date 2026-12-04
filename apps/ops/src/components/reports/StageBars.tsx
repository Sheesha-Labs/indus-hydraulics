import type { StageRow } from '@indus/ops-core'
import { ChartFigure, LegendSwatch } from '@indus/ops-ui/chart'
import { cn } from '@indus/ops-ui/lib/cn'
import type { Route } from 'next'
import Link from 'next/link'
import { reportMoney } from './format'

const pct = (part: number, whole: number) =>
  `${whole > 0 ? Math.min(100, (part / whole) * 100) : 0}%`

/**
 * Board 55 "By stage": per pipeline column, the open value as a light track and the weighted value as a dark bar,
 * the count inside, the open value and the stage probability (from settings) beside it.
 */
export default function StageBars({
  rows,
  currency,
  ownProbability,
  settingsHref,
}: {
  rows: readonly StageRow[]
  currency: string
  ownProbability: number
  settingsHref: Route | null
}) {
  const max = Math.max(1, ...rows.map((r) => r.openValue))
  return (
    <ChartFigure
      title="By stage"
      table={{
        head: ['Stage', 'Enquiries', 'Open value', 'Weighted', 'Probability'],
        rows: rows.map((r) => ({
          key: r.column,
          cells: [
            r.label,
            String(r.count),
            reportMoney(currency, r.openValue, true),
            reportMoney(currency, r.weightedValue, true),
            r.probabilityPct === null ? '—' : `${r.probabilityPct}%`,
          ],
        })),
      }}
    >
      <div aria-hidden="true" className="flex flex-col gap-4">
        {rows.map((r) => (
          <div
            key={r.column}
            className="grid grid-cols-[96px_minmax(0,1fr)_90px_40px] items-center gap-3 text-[12.5px]"
          >
            <span>{r.label}</span>
            <svg className="block h-[26px] w-full">
              <rect width="100%" height="26" rx="2" className="fill-io-fill" />
              <rect
                width={pct(r.openValue, max)}
                height="26"
                rx="2"
                className="fill-io-accent-tint"
              />
              <rect
                width={pct(r.weightedValue, max)}
                height="26"
                rx="2"
                className="fill-io-accent"
              />
              <text
                x="8"
                y="17"
                className={cn(
                  'text-[11px]',
                  r.weightedValue / max >= 0.3 ? 'fill-white' : 'fill-io-ink-2'
                )}
              >
                {r.count} enquir{r.count === 1 ? 'y' : 'ies'}
              </text>
            </svg>
            <span className="tabular-nums">{reportMoney(currency, r.openValue, true)}</span>
            <span className="text-io-ink-3 text-right tabular-nums">
              {r.probabilityPct === null ? '—' : `${r.probabilityPct}%`}
            </span>
          </div>
        ))}
      </div>
      <div className="text-io-ink-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
        <span className="inline-flex items-center gap-1.5">
          <LegendSwatch tone="acc" />
          Weighted
        </span>
        <span className="inline-flex items-center gap-1.5">
          <LegendSwatch tone="l" />
          Open value
        </span>
        {settingsHref ? (
          <Link href={settingsHref} className="text-io-accent io-focus rounded-io-tag">
            % = probability set in Settings
          </Link>
        ) : (
          <span>% = probability set in Settings</span>
        )}
        {ownProbability ? (
          <span className="text-io-ink-3">
            {ownProbability} enquir{ownProbability === 1 ? 'y uses its' : 'ies use their'} own
            probability
          </span>
        ) : null}
      </div>
    </ChartFigure>
  )
}
