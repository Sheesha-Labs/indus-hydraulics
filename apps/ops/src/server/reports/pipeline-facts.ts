import 'server-only'
import { averageMargin, buildPipelineFacts, type Fact } from '@indus/ops-core'
import { loadPipelineReport, pipelineContext } from '../../data/reports/pipeline'
import type { ReportViewer } from '../../data/reports/shared'

/** Pipeline and margin facts for the insight job (board 55, S33-T04); the period key is the owner filter. */
export async function pipelineFactsFor(
  viewer: ReportViewer,
  _currency: string,
  now: Date,
  owner: 'all' | 'owner' | 'helper' = 'all'
): Promise<{ facts: Fact[]; deniedNames: string[] }> {
  const r = await loadPipelineReport(owner, viewer, await pipelineContext(), now)
  return { facts: pipelineFacts(r), deniedNames: [] }
}

/** The same facts the page computes, from the same read. */
export function pipelineFacts(r: Awaited<ReturnType<typeof loadPipelineReport>>): Fact[] {
  return buildPipelineFacts({
    rows: r.enquiries,
    currency: r.fx.currency,
    margins: r.margins
      ? {
          trades: r.margins.trades.map((t) => ({
            name: t.tradeName ?? 'Uncategorised',
            sell: t.sell,
            grossProfit: t.grossProfit,
          })),
          belowFloorThisQuarter: r.margins.belowFloorThisQuarter,
          floorPct: r.floorPct,
          periodMarginPct: averageMargin(r.margins.months),
        }
      : null,
  })
}
