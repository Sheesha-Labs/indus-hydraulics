import 'server-only'
import type { Fact } from '@indus/ops-core'
import type { ReportViewer } from '../../data/reports/shared'

/** Pipeline and margin facts for the insight job (board 55, S33-T04). */
export async function pipelineFactsFor(
  _viewer: ReportViewer,
  _currency: string,
  _now: Date
): Promise<{ facts: Fact[]; deniedNames: string[] }> {
  return { facts: [], deniedNames: [] }
}
