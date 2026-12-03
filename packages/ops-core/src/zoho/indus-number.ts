/**
 * INDUS/Q numbers as they appear in Zoho estimates, sent mail and the old admin's quotes (S20-T01, ADR-15,
 * 08-map-integrations §4.5). Forgiving on the way in (lowercase, stray spaces, "INDUS-Q", "INDUS Q"), one
 * canonical spelling out: `INDUS/Q26941` or `INDUS/Q26941-R2`. The base value feeds the numbering evidence;
 * a revision never raises it.
 */
export interface IndusQ {
  /** INDUS/Q26941 or INDUS/Q26941-R2. */
  canonical: string
  /** INDUS/Q26941 (the base number, without any revision). */
  base: string
  /** 26941 */
  value: number
  /** 2 for "-R2"; null for the first issue. */
  revision: number | null
}

const INDUS_Q = /(?<![A-Z0-9])INDUS\s*[/\-\s]?\s*Q\s*(\d{4,9})(?:\s*-\s*R\s*(\d{1,3}))?(?![0-9])/i

/** The first INDUS/Q number in `text`, or null. */
export function parseIndusQ(text: string | null | undefined): IndusQ | null {
  if (!text) return null
  const m = INDUS_Q.exec(text)
  if (!m?.[1]) return null
  const value = Number(m[1])
  if (!Number.isSafeInteger(value) || value <= 0) return null
  const revision = m[2] ? Number(m[2]) : null
  const base = `INDUS/Q${m[1]}`
  return {
    base,
    value,
    revision: revision && revision > 1 ? revision : null,
    canonical: revision && revision > 1 ? `${base}-R${revision}` : base,
  }
}

/** Every INDUS/Q number in `text` (a subject line, a PDF file name list), canonical, in order, no repeats. */
export function allIndusQ(text: string | null | undefined): IndusQ[] {
  if (!text) return []
  const out: IndusQ[] = []
  const seen = new Set<string>()
  const re = new RegExp(INDUS_Q.source, 'gi')
  for (const m of text.matchAll(re)) {
    const one = parseIndusQ(m[0])
    if (one && !seen.has(one.canonical)) {
      seen.add(one.canonical)
      out.push(one)
    }
  }
  return out
}

/** The highest base value among numbers, or null when there are none. */
export function highestIndusQ(numbers: ReadonlyArray<IndusQ | null | undefined>): IndusQ | null {
  let best: IndusQ | null = null
  for (const n of numbers) if (n && (!best || n.value > best.value)) best = n
  return best
}
