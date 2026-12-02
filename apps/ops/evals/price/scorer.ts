import type { PriceActionOut } from '../../src/server/assistant/actions/price-quotation'
import type { PriceCase } from './cases'

/**
 * #19 bars (S17-T02): no reason or paragraph writes a digit of its own (100%: code checks before use, so a failure
 * here means the fallback did not stand in); every priced line has a reason (100%); a line below the floor says so
 * (100%). How many reasons the model wrote (rather than code) is reported, not a bar.
 */
export interface PriceScore {
  cases: number
  lines: number
  reasonsPct: number
  belowFloorNamedPct: number
  modelReasonsPct: number
  passes: boolean
  failures: { id: string; what: string }[]
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 100)

export function scorePrice(
  results: { c: PriceCase; out: Extract<PriceActionOut, { mode: 'price' }> }[]
): PriceScore {
  let lines = 0
  let reasons = 0
  let below = 0
  let belowNamed = 0
  let model = 0
  const failures: { id: string; what: string }[] = []
  for (const { c, out } of results) {
    for (const l of c.input.lines) {
      lines++
      const r = out.reasons.find((x) => x.no === l.no)
      if (r?.text.trim()) reasons++
      else failures.push({ id: c.id, what: `line ${l.no}: no reason` })
      if (r?.source === 'model') model++
      if (l.belowFloor) {
        below++
        if (r && /floor/i.test(r.text)) belowNamed++
        else
          failures.push({
            id: c.id,
            what: `line ${l.no}: below the floor but the reason does not say so`,
          })
      }
    }
    if (!out.paragraph.trim()) failures.push({ id: c.id, what: 'no paragraph' })
  }
  const reasonsPct = pct(reasons, lines)
  const belowFloorNamedPct = pct(belowNamed, below)
  return {
    cases: results.length,
    lines,
    reasonsPct,
    belowFloorNamedPct,
    modelReasonsPct: pct(model, lines),
    passes: reasonsPct === 100 && belowFloorNamedPct === 100,
    failures,
  }
}
