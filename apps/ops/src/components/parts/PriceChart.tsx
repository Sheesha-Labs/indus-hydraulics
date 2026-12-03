import type { ChartSeries } from '@indus/ops-core'

/**
 * Board 163 · the price history chart (S29-T02): one line per supplier, "Indus quoted" and "Won", in AED or USD.
 * SVG with presentation attributes only (no inline style); colours are token classes on the strokes.
 */
const W = 640
const H = 200
const PAD = 28
const STROKE: Record<ChartSeries['kind'], string> = {
  supplier: 'stroke-io-ink-3',
  quoted: 'stroke-io-accent',
  won: 'stroke-io-ok',
}

export default function PriceChart({ series, unit }: { series: ChartSeries[]; unit: string }) {
  const points = series.flatMap((s) => s.points)
  if (points.length < 2)
    return <p className="text-io-ink-3 m-0 text-[12.5px]">Not enough prices yet to draw a line.</p>
  const times = points.map((p) => Date.parse(`${p.on}T00:00:00Z`))
  const t0 = Math.min(...times)
  const t1 = Math.max(...times) || t0 + 1
  const v0 = Math.min(...points.map((p) => p.value))
  const v1 = Math.max(...points.map((p) => p.value))
  const x = (on: string) =>
    PAD + ((Date.parse(`${on}T00:00:00Z`) - t0) / Math.max(1, t1 - t0)) * (W - 2 * PAD)
  const y = (v: number) => H - PAD - ((v - v0) / Math.max(1e-9, v1 - v0)) * (H - 2 * PAD)
  return (
    <figure className="m-0 flex flex-col gap-2">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Price history in ${unit}, ${series.length} series`}
        className="w-full"
      >
        <line
          x1={PAD}
          y1={H - PAD}
          x2={W - PAD}
          y2={H - PAD}
          className="stroke-io-line"
          strokeWidth={1}
        />
        <text x={PAD} y={PAD - 8} className="fill-io-ink-3 text-[10px]">
          {unit} {Math.round(v1).toLocaleString('en-US')}
        </text>
        <text x={PAD} y={H - 8} className="fill-io-ink-3 text-[10px]">
          {unit} {Math.round(v0).toLocaleString('en-US')}
        </text>
        {series.map((s) => (
          <g key={s.key}>
            <polyline
              fill="none"
              strokeWidth={s.kind === 'supplier' ? 1.25 : 2}
              className={STROKE[s.kind]}
              points={s.points
                .map((p) => `${x(p.on).toFixed(1)},${y(p.value).toFixed(1)}`)
                .join(' ')}
            />
            {s.points.map((p) => (
              <circle
                key={`${s.key}${p.on}${p.value}`}
                cx={x(p.on)}
                cy={y(p.value)}
                r={2.5}
                className={`${STROKE[s.kind]} fill-io-card`}
                strokeWidth={1.5}
              />
            ))}
          </g>
        ))}
      </svg>
      <figcaption className="text-io-ink-3 flex flex-wrap gap-3 text-[12px]">
        {series.map((s) => (
          <span key={s.key}>
            {s.kind === 'supplier' ? '—' : s.kind === 'won' ? '● ' : '◆ '}
            {s.label}
          </span>
        ))}
      </figcaption>
    </figure>
  )
}
