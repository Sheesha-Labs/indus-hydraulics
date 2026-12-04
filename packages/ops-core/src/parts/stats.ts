/**
 * Board 162 · part statistics (S29-T01). Pure: computed by ops.parts.stats.refresh and stored on ops.part_stat, so
 * the index is one indexed read.
 */
export interface QuotedForPart {
  /** Sell value of the part's lines on the quotation, in AED at the quotation's FX. */
  valueAed: number
  outcome: 'won' | 'lost' | null
}

/** Win rate by value over decided quotations (won ÷ won + lost), as a percentage to one place; null when none decided. */
export function winRateByValue(quotations: readonly QuotedForPart[]): number | null {
  let won = 0
  let decided = 0
  for (const q of quotations) {
    if (!q.outcome) continue
    decided += q.valueAed
    if (q.outcome === 'won') won += q.valueAed
  }
  return decided > 0 ? Math.round((won / decided) * 1000) / 10 : null
}

const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/**
 * The price trend in percent: the median AED unit price of the last quarter against the quarter before, within 12
 * months; null without an observation in both quarters.
 */
export function priceTrendPct(
  observations: ReadonlyArray<{ on: string; unitPriceAed: number }>,
  today: string
): number | null {
  const t = Date.parse(`${today}T00:00:00Z`)
  const q = 91 * 86_400_000
  const last: number[] = []
  const previous: number[] = []
  for (const o of observations) {
    const age = t - Date.parse(`${o.on}T00:00:00Z`)
    if (age < 0) continue
    if (age <= q) last.push(o.unitPriceAed)
    else if (age <= 2 * q) previous.push(o.unitPriceAed)
  }
  const a = median(last)
  const b = median(previous)
  if (a == null || b == null || b === 0) return null
  return Math.round(((a - b) / b) * 1000) / 10
}

export interface CatalogueSuggestSettings {
  minAsks: number
  minClients: number
  windowMonths: number
}

/** Asked often enough to be on the website (board 166's threshold, settings parts.catalogue_suggest). */
export function isAskedOften(
  stat: { asked6m: number; clients6m: number },
  s: CatalogueSuggestSettings
): boolean {
  return stat.asked6m >= s.minAsks && stat.clients6m >= s.minClients
}
