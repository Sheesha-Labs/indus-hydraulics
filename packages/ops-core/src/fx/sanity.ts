import type { CbuaeRow } from './parse-cbuae'

/**
 * Sanity checks on a day's rates (S15-T02, 08 §5): USD within the peg ± tolerance; every rate within ±dayMoveMaxPct
 * of its previous stored rate; positive and finite; an unlabelled row ~100× (or 1/100×) its previous per-1 rate is
 * a unit nobody printed. A failing row is not stored: yesterday's stays, marked stale.
 */
export interface FxSanitySettings {
  usdPeg: number
  usdTolerance: number
  dayMoveMaxPct: number
}

export type SanityVerdict =
  | { currency: string; ok: true }
  | {
      currency: string
      ok: false
      reason: 'usd_peg' | 'day_move' | 'unit_unclear' | 'not_positive'
      detail: string
    }

export function checkRates(
  rows: readonly CbuaeRow[],
  previous: ReadonlyMap<string, string>,
  s: FxSanitySettings
): SanityVerdict[] {
  return rows.map((r) => {
    const v = Number(r.aedPerUnit)
    if (!Number.isFinite(v) || v <= 0)
      return { currency: r.currency, ok: false, reason: 'not_positive', detail: `${r.aedPerUnit}` }
    if (r.currency === 'USD' && Math.abs(v - s.usdPeg) > s.usdTolerance)
      return {
        currency: r.currency,
        ok: false,
        reason: 'usd_peg',
        detail: `USD ${r.aedPerUnit} is outside ${s.usdPeg} ± ${s.usdTolerance}`,
      }
    const prev = previous.get(r.currency)
    if (prev) {
      const p = Number(prev)
      const ratio = v / p
      if (
        !r.unitLabelled &&
        (Math.abs(ratio - 100) / 100 <= 0.1 || Math.abs(ratio - 0.01) / 0.01 <= 0.1)
      )
        return {
          currency: r.currency,
          ok: false,
          reason: 'unit_unclear',
          detail: `${r.currency} ${r.printedRate} with no unit printed is ~${ratio > 1 ? 100 : 0.01}× the last rate ${prev}`,
        }
      const move = Math.abs(ratio - 1) * 100
      if (move > s.dayMoveMaxPct)
        return {
          currency: r.currency,
          ok: false,
          reason: 'day_move',
          detail: `${r.currency} moved ${move.toFixed(1)} % from ${prev}`,
        }
    }
    return { currency: r.currency, ok: true }
  })
}
