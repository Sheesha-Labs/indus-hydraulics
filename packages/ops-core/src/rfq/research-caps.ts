/**
 * Research spend caps (S13-T02, C14, board 127 "Cap reached"). Pure, on 6-decimal USD strings held as bigint
 * micro-dollars (no floats touch money).
 *
 * The enquiry has one cap (research.cap, USD 5) plus the Owner's extra allowance once reached (USD 3). What is left
 * is split equally between the groups that still have regions to search; a group's share is split equally between
 * its remaining regions, with a floor (research.limits minSweepUsd). The plan is recomputed before every sweep, so a
 * group that finished under its share leaves the rest to the others: unused budget rolls over by construction.
 */
const USD = /^(\d+)(?:\.(\d{1,6}))?$/

function micro(s: string): bigint {
  const m = USD.exec(s.trim())
  if (!m) throw new RangeError(`not a USD amount: "${s}"`)
  return BigInt(m[1]!) * 1_000_000n + BigInt((m[2] ?? '').padEnd(6, '0'))
}

function usd(n: bigint): string {
  const v = n < 0n ? 0n : n
  return `${v / 1_000_000n}.${(v % 1_000_000n).toString().padStart(6, '0')}`
}

export interface CapPlanInput {
  capUsd: string
  extraAllowanceUsd: string
  /** Spent on the whole run so far. */
  spentUsd: string
  minSweepUsd: string
  groups: readonly { id: string; remainingRegions: number }[]
}

export interface GroupCap {
  groupCapUsd: string
  sweepCapUsd: string
}

export function planSubCaps(i: CapPlanInput): Map<string, GroupCap> {
  const left = micro(i.capUsd) + micro(i.extraAllowanceUsd) - micro(i.spentUsd)
  const working = i.groups.filter((g) => g.remainingRegions > 0)
  const out = new Map<string, GroupCap>()
  if (!working.length) return out
  const remaining = left < 0n ? 0n : left
  const share = remaining / BigInt(working.length)
  const floor = micro(i.minSweepUsd)
  for (const g of working) {
    let sweep = share / BigInt(g.remainingRegions)
    if (sweep < floor) sweep = floor
    if (sweep > remaining) sweep = remaining
    out.set(g.id, { groupCapUsd: usd(share), sweepCapUsd: usd(sweep) })
  }
  return out
}

/** Reached when what was spent is at or over the cap plus any extra allowance. */
export function capState(
  spentUsd: string,
  capUsd: string,
  extraAllowanceUsd: string
): 'ok' | 'reached' {
  return micro(spentUsd) >= micro(capUsd) + micro(extraAllowanceUsd) ? 'reached' : 'ok'
}

/** Until this many sweeps have a measured cost, the default average is used (C14 sizing). */
export const MEASURED_SWEEPS_MIN = 20
export const DEFAULT_SWEEP_USD = '0.550000'

/**
 * Board 122 "Estimated cost USD a–b": sweeps × the average sweep cost (measured once 20 sweeps exist), from half
 * of that to all of it, never above the cap (the run stops there and asks).
 */
export function estimateRunCost(i: {
  groups: number
  regions: number
  capUsd: string
  measuredSweepCosts: readonly string[]
}): { lowUsd: string; highUsd: string; perSweepUsd: string; measured: boolean } {
  const measured = i.measuredSweepCosts.length >= MEASURED_SWEEPS_MIN
  const avg = measured
    ? i.measuredSweepCosts.reduce((s, c) => s + micro(c), 0n) / BigInt(i.measuredSweepCosts.length)
    : micro(DEFAULT_SWEEP_USD)
  const sweeps = BigInt(Math.max(0, i.groups) * Math.max(0, i.regions))
  const cap = micro(i.capUsd)
  const high = sweeps * avg > cap ? cap : sweeps * avg
  const low = (sweeps * avg) / 2n > cap ? cap : (sweeps * avg) / 2n
  return { lowUsd: usd(low), highUsd: usd(high), perSweepUsd: usd(avg), measured }
}

/** "USD 2–4", "USD 0.60–1.20", or "USD 5.00" when both ends are the cap. */
export function formatEstimate(lowUsd: string, highUsd: string): string {
  const round = (s: string) => {
    const n = micro(s)
    return n >= 2_000_000n && n % 1_000_000n === 0n
      ? (n / 1_000_000n).toString()
      : usd(n).replace(/(\.\d{2})\d+$/, '$1')
  }
  if (lowUsd === highUsd) return `USD ${usd(micro(highUsd)).replace(/(\.\d{2})\d+$/, '$1')}`
  const l = micro(lowUsd)
  const h = micro(highUsd)
  if (l >= 1_000_000n && h >= 1_000_000n) {
    const lw = (l + 500_000n) / 1_000_000n
    const hw = (h + 500_000n) / 1_000_000n
    if (lw !== hw) return `USD ${lw}–${hw}`
  }
  return `USD ${round(lowUsd)}–${round(highUsd)}`
}
