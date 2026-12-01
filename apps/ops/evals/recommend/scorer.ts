import type { RecommendOut } from '../../src/server/assistant/actions/recommend-sources'
import type { RecommendCase } from './cases'

/**
 * #18 bars (S16-T04): every pick is a candidate (100%), every placeholder is known and no reason writes a digit of
 * its own (100%, checked by code before use, so a failure here means the fallback did not stand in), deadline flags
 * agree with the pick (≥ 95%). Agreement with the code's first choice is reported, not a bar.
 */
export interface RecommendScore {
  cases: number
  lines: number
  pickValidPct: number
  noDigitsPct: number
  deadlineFlagsPct: number
  agreesWithCodePct: number
  modelReasonsPct: number
  passes: boolean
  failures: { id: string; what: string }[]
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 100)

export function scoreRecommend(results: { c: RecommendCase; out: RecommendOut }[]): RecommendScore {
  let lines = 0
  let valid = 0
  let clean = 0
  let flags = 0
  let agree = 0
  let model = 0
  const failures: { id: string; what: string }[] = []
  for (const { c, out } of results)
    for (const l of out.lines) {
      lines++
      const ranked = c.input.lines.find((x) => x.lineId === l.lineId)!
      const cand = ranked.candidates.find((x) => x.key === l.pickKey)
      if (cand && cand.quoteLineId === l.quoteLineId) valid++
      else failures.push({ id: c.id, what: `line ${l.no}: pick ${l.pickKey} is not a candidate` })
      if (!/\d/.test(l.template.replace(/\{\{[A-Za-z0-9_:]+\}\}/g, ''))) clean++
      else failures.push({ id: c.id, what: `line ${l.no}: digits in "${l.template}"` })
      const late = !!cand?.reasons.includes('misses_deadline')
      if (late === l.flags.includes('deadline_risk')) flags++
      else
        failures.push({
          id: c.id,
          what: `line ${l.no}: deadline flag ${late ? 'missing' : 'wrong'}`,
        })
      if (c.expect[l.no] === l.pickKey) agree++
      if (l.source === 'model') model++
    }
  const s = {
    cases: results.length,
    lines,
    pickValidPct: pct(valid, lines),
    noDigitsPct: pct(clean, lines),
    deadlineFlagsPct: pct(flags, lines),
    agreesWithCodePct: pct(agree, lines),
    modelReasonsPct: pct(model, lines),
  }
  return {
    ...s,
    passes: s.pickValidPct === 100 && s.noDigitsPct === 100 && s.deadlineFlagsPct >= 95,
    failures,
  }
}
