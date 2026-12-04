import type { GapRow } from '@indus/ops-core'

/**
 * Board 65 · validity Gantt (SVG, Timeline kit): one row per supplier quote, a bar to its validity; the stretch
 * where our quotation is open and the supplier's price has lapsed is marked; "Quotation sent" and "Our validity
 * ends" as markers. Geometry is SVG attributes, never inline style.
 */
const W = 300
const ROW = 22
const LEFT = 0

export default function ValidityGantt({
  rows,
  from,
  ourUntil,
  sentOn,
}: {
  rows: GapRow[]
  from: string
  ourUntil: string
  sentOn: string | null
}) {
  const dated = rows.filter((r) => r.validUntil)
  const end = [ourUntil, ...dated.map((r) => r.validUntil!)].sort().at(-1)!
  const t0 = Date.parse(`${from}T00:00:00Z`)
  const span = Math.max(1, Date.parse(`${end}T00:00:00Z`) - t0)
  const x = (d: string) =>
    LEFT + Math.max(0, Math.min(W, ((Date.parse(`${d}T00:00:00Z`) - t0) / span) * W))
  const h = dated.length * ROW + 16
  return (
    <svg
      role="img"
      aria-label={`Supplier validity against ours, to ${ourUntil}`}
      viewBox={`0 0 ${W} ${h}`}
      className="h-auto w-full"
    >
      {dated.map((r, i) => {
        const y = i * ROW + 4
        const vx = x(r.validUntil!)
        return (
          <g key={r.supplierQuoteId}>
            <rect x={0} y={y} width={vx} height={10} rx={3} className="fill-io-accent" />
            {r.gapDays > 0 ? (
              <rect
                x={vx}
                y={y}
                width={Math.max(0, x(ourUntil) - vx)}
                height={10}
                rx={3}
                className="fill-io-bad-tint stroke-io-bad"
              />
            ) : null}
          </g>
        )
      })}
      <line
        x1={x(ourUntil)}
        x2={x(ourUntil)}
        y1={0}
        y2={h - 10}
        className="stroke-io-ink-2"
        strokeDasharray="3 3"
      />
      {sentOn ? (
        <line
          x1={x(sentOn)}
          x2={x(sentOn)}
          y1={0}
          y2={h - 10}
          className="stroke-io-ok"
          strokeDasharray="2 2"
        />
      ) : null}
      <text x={x(ourUntil)} y={h - 1} textAnchor="end" className="fill-io-ink-3 text-[9px]">
        Our validity ends
      </text>
    </svg>
  )
}
