import type { Fact } from './facts'

/**
 * Insight verification (S33-T03): an insight the model wrote is kept only when every fact it cites exists, every
 * number in its text equals a value of a cited fact (rounding allowed to the precision written), it is at most 220
 * characters, it makes no stock claim, and — for a masked scope — it names no supplier or client.
 */
export const INSIGHT_MAX_CHARS = 220

const STOCK = /\b(in stock|ex-stock|ex stock|hold stock|holds stock|from stock|stock|warehouse)\b/i

export type InsightVerdict = { ok: true } | { ok: false; reason: string }

interface NumberToken {
  raw: string
  value: number
  /** Half a unit in the last written place (after k/m scaling). */
  tolerance: number
  percent: boolean
}

const TOKEN = /[−-]?\d[\d,]*(?:\.\d+)?\s*(?:k|m|bn)?\b%?/gi

export function numberTokens(text: string): NumberToken[] {
  const out: NumberToken[] = []
  for (const m of text.matchAll(TOKEN)) {
    const raw = m[0].trim()
    const neg = /^[−-]/.test(raw)
    const body = raw.replace(/^[−-]/, '')
    const percent = body.endsWith('%')
    const unit = /(k|m|bn)%?$/i.exec(body.replace(/\s+/g, ''))?.[1]?.toLowerCase()
    const digits = body.replace(/[^\d.]/g, '')
    if (!digits || digits === '.') continue
    const scale = unit === 'k' ? 1e3 : unit === 'm' ? 1e6 : unit === 'bn' ? 1e9 : 1
    const dp = digits.includes('.') ? digits.split('.')[1]!.length : 0
    const n = Number(digits) * scale * (neg ? -1 : 1)
    if (!Number.isFinite(n)) continue
    out.push({ raw, value: n, tolerance: (0.5 * scale) / 10 ** dp + (percent ? 0.05 : 0), percent })
  }
  return out
}

export function verifyInsight(
  insight: { text: string; factIds: readonly string[] },
  facts: readonly Fact[],
  o: { masked?: boolean; deniedNames?: readonly string[] } = {}
): InsightVerdict {
  const text = insight.text.trim()
  if (!text) return { ok: false, reason: 'empty' }
  if (text.length > INSIGHT_MAX_CHARS)
    return { ok: false, reason: `longer than ${INSIGHT_MAX_CHARS} characters` }
  if (STOCK.test(text)) return { ok: false, reason: 'mentions stock' }
  if (!insight.factIds.length) return { ok: false, reason: 'cites no fact' }
  const byId = new Map(facts.map((f) => [f.id, f]))
  const cited = insight.factIds.map((id) => byId.get(id))
  const unknown = insight.factIds.filter((_, k) => !cited[k])
  if (unknown.length) return { ok: false, reason: `unknown fact ${unknown.join(', ')}` }
  if (o.masked && o.deniedNames?.length) {
    const lower = text.toLowerCase()
    const hit = o.deniedNames.find(
      (n) => n.trim().length > 2 && lower.includes(n.trim().toLowerCase())
    )
    if (hit) return { ok: false, reason: 'names a company' }
  }
  const values = cited.flatMap((f) => f!.values.map((x) => x.value))
  for (const t of numberTokens(text)) {
    const ok = values.some(
      (v) =>
        Math.abs(v - t.value) <= t.tolerance ||
        Math.abs(Math.abs(v) - Math.abs(t.value)) <= t.tolerance
    )
    if (!ok) return { ok: false, reason: `number ${t.raw} is not in a cited fact` }
  }
  return { ok: true }
}
