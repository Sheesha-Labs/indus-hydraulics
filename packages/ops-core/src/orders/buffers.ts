/**
 * Production buffers (S25-T01, board 41). Calendar days, as the board reads them ("14 Dec less 15 days freight =
 * 29 Nov"). Pure.
 *
 *   latestReadyDate   the client's delivery date less the transit days (the selected freight quote's, else the
 *                     order's plan, else the default for the mode)
 *   poBuffer          days between a PO's current ready date and the latest ready date (negative: late)
 *   poRisk            late below zero; at risk within the buffer threshold or after a slip over the ask threshold;
 *                     ahead when earlier than promised; else on track
 */
const DAY = 86_400_000
const t = (d: string) => Date.parse(`${d}T00:00:00Z`)
const k = (n: number) => new Date(n).toISOString().slice(0, 10)

export function latestReadyDate(requiredDeliveryDate: string, transitDays: number): string {
  return k(t(requiredDeliveryDate) - transitDays * DAY)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((t(to) - t(from)) / DAY)
}

export function poBuffer(latestReady: string, readyDateCurrent: string): number {
  return daysBetween(readyDateCurrent, latestReady)
}

export function slipDays(promised: string | null, current: string | null): number {
  return promised && current ? daysBetween(promised, current) : 0
}

export type PoRisk = 'late' | 'at_risk' | 'ahead' | 'on_track'

export function poRisk(i: {
  buffer: number | null
  slip: number
  atRiskBufferDays: number
  slipAskDays: number
}): PoRisk {
  if (i.buffer !== null && i.buffer < 0) return 'late'
  if ((i.buffer !== null && i.buffer <= i.atRiskBufferDays) || i.slip > i.slipAskDays)
    return 'at_risk'
  if (i.slip < 0) return 'ahead'
  return 'on_track'
}
