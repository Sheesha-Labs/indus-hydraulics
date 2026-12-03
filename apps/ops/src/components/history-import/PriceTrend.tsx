import type { PriceObs } from '../../data/history-import-review'

/**
 * Board 120 · the price trend (S20-T06): hand-written SVG, two series (supplier price, Indus quoted) on an AED axis,
 * one dot per observation with presentation attributes only; a flagged dot is red and labelled. No chart library.
 */
const W = 640
const H = 200
const PAD = { l: 64, r: 12, t: 24, b: 28 }

export default function PriceTrend({
  obs,
  onPick,
}: {
  obs: PriceObs[]
  onPick?: (id: string) => void
}) {
  const pts = obs
    .filter((o) => o.aed !== null && o.date)
    .map((o) => ({ ...o, t: Date.parse(o.date!), v: o.aed! }))
  if (!pts.length)
    return (
      <p className="text-io-ink-2 m-0 text-[12.5px]">No price with a date and a rate to draw.</p>
    )
  const t0 = Math.min(...pts.map((p) => p.t))
  const t1 = Math.max(...pts.map((p) => p.t), t0 + 1)
  const v0 = Math.min(...pts.map((p) => p.v)) * 0.95
  const v1 = Math.max(...pts.map((p) => p.v), v0 + 1) * 1.05
  const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r)
  const y = (v: number) => H - PAD.b - ((v - v0) / (v1 - v0)) * (H - PAD.t - PAD.b)
  const ticks = [0, 1, 2, 3].map((i) => v0 + ((v1 - v0) * i) / 3)
  const flagged = pts.find((p) => p.ask.includes('decimal'))
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Supplier and quoted prices in AED over time"
      className="h-auto w-full"
    >
      {ticks.map((v) => (
        <g key={v}>
          <line
            x1={PAD.l}
            x2={W - PAD.r}
            y1={y(v)}
            y2={y(v)}
            className="stroke-io-line"
            strokeWidth={1}
          />
          <text x={8} y={y(v) + 4} className="fill-io-ink-3 text-[10.5px]">
            AED {Math.round(v)}
          </text>
        </g>
      ))}
      {pts.map((p) => (
        <circle
          key={p.id}
          cx={x(p.t)}
          cy={y(p.v)}
          r={5}
          className={
            p.ask.includes('decimal')
              ? 'fill-io-bad-solid'
              : p.kind === 'indus'
                ? 'fill-io-ok-solid'
                : 'fill-io-navy'
          }
          onClick={() => onPick?.(p.id)}
        >
          <title>{`${p.kind === 'indus' ? 'Indus quoted' : 'Supplier price'} · ${p.currency ?? ''} ${p.printed} · AED ${p.v.toFixed(2)}`}</title>
        </circle>
      ))}
      {flagged ? (
        <text
          x={Math.min(x(flagged.t) + 8, W - 140)}
          y={PAD.t - 8}
          className="fill-io-bad text-[11px]"
        >
          {flagged.currency} {flagged.printed}? check decimal
        </text>
      ) : null}
    </svg>
  )
}
