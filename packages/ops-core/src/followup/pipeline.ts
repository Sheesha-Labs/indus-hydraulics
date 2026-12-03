import { probabilityFor } from './probability'

/**
 * Board 160's summary (S23-T04): "Awaiting decision USD 1,284,000 · weighted USD 412,300". Each awaiting group's
 * value is converted to USD through the stored CBUAE rates (AED per unit, never a hard-coded peg) and weighted by
 * its probability: the logged value, else the client status's default, else the on-send default. A currency with
 * no stored rate is left out and named. Pure.
 */
export interface PipelineValueGroup {
  currency: string
  total: number
  clientStatus: string | null
  probabilityPct: number | null
}

export interface PipelineSummary {
  totalUsd: number
  weightedUsd: number
  missingRates: string[]
}

export function pipelineSummary(
  groups: readonly PipelineValueGroup[],
  aedPerUnit: Readonly<Record<string, string | number>>,
  probability: { onSend: number; byClientStatus: Readonly<Record<string, number>> }
): PipelineSummary {
  const usd = Number(aedPerUnit.USD ?? NaN)
  const missing = new Set<string>()
  let total = 0
  let weighted = 0
  for (const g of groups) {
    const rate = g.currency === 'AED' ? 1 : Number(aedPerUnit[g.currency] ?? NaN)
    if (!Number.isFinite(rate) || !Number.isFinite(usd) || usd <= 0) {
      missing.add(g.currency)
      continue
    }
    const v = g.currency === 'USD' ? g.total : (g.total * rate) / usd
    const pct =
      probabilityFor(g.clientStatus, probability.byClientStatus, g.probabilityPct) ??
      probability.onSend
    total += v
    weighted += (v * pct) / 100
  }
  return {
    totalUsd: Math.round(total),
    weightedUsd: Math.round(weighted),
    missingRates: [...missing].sort(),
  }
}

/** Where a row's probability comes from, for the column's "default" marker and the export. */
export function probabilitySource(
  clientStatus: string | null,
  typed: number | null,
  table: Readonly<Record<string, number>>
): 'logged' | 'status' | 'on_send' {
  if (typed !== null) return 'logged'
  return clientStatus && typeof table[clientStatus] === 'number' ? 'status' : 'on_send'
}
