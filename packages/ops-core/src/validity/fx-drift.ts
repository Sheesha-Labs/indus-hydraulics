/**
 * FX drift since the supplier quotes were logged (S23-T05, board 65; ADR-18): per currency, the latest CBUAE rate
 * against the rate locked at capture, and whether it is within the reprice tolerance. Pure.
 */
export interface FxDrift {
  currency: string
  lockedRate: number
  latestRate: number
  driftPct: number
  within: boolean
  sentence: string
}

export function fxDrift(
  locked: ReadonlyArray<{ currency: string; rateToAed: number }>,
  latest: Readonly<Record<string, string | number>>,
  tolerancePct: number
): FxDrift[] {
  const by = new Map<string, number[]>()
  for (const l of locked)
    if (l.currency !== 'AED' && Number.isFinite(l.rateToAed) && l.rateToAed > 0)
      by.set(l.currency, [...(by.get(l.currency) ?? []), l.rateToAed])
  const out: FxDrift[] = []
  for (const [ccy, rates] of by) {
    const now = Number(latest[ccy])
    if (!Number.isFinite(now) || now <= 0) continue
    const lockedRate = rates.reduce((a, b) => a + b, 0) / rates.length
    const pct = ((now - lockedRate) / lockedRate) * 100
    const rounded = Math.round(pct * 10) / 10
    const within = Math.abs(pct) <= tolerancePct
    out.push({
      currency: ccy,
      lockedRate,
      latestRate: now,
      driftPct: rounded,
      within,
      sentence: `${ccy} is ${rounded >= 0 ? '+' : '−'}${Math.abs(rounded).toFixed(1)}% since the quotes were logged, ${within ? 'within' : 'outside'} the ${tolerancePct}% tolerance`,
    })
  }
  return out.sort((a, b) => a.currency.localeCompare(b.currency))
}
