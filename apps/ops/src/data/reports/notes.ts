import 'server-only'
import { encodeEvidenceId, fallbackFacts, type Fact } from '@indus/ops-core'
import { dataHashOf, requestInsights, type InsightReport } from '../../server/reports/insights'

/**
 * The insight note a report page shows (S33-T03/T04): the stored note when it was written from exactly these facts,
 * each insight with its Why? evidence id; otherwise the two most significant facts as plain sentences while the job
 * writes a new note (requested here, deduplicated by the event id). The page never calls the model.
 */
export type ReportNote =
  | { status: 'ready'; items: Array<{ text: string; factIds: string[]; evidenceId: string }> }
  | { status: 'preparing'; fallback: string[] }

export async function noteFor(i: {
  report: InsightReport
  periodKey: string
  scopeKey: string
  facts: readonly Fact[]
  stored: { id: string; dataHash: string; insights: Array<{ text: string; factIds: string[] }> } | null
}): Promise<ReportNote> {
  const hash = dataHashOf(i.facts)
  if (i.stored && i.stored.dataHash === hash)
    return {
      status: 'ready',
      items: i.stored.insights.map((x, k) => ({
        ...x,
        evidenceId: encodeEvidenceId({ kind: 'insight', insightId: i.stored!.id, index: k + 1 }),
      })),
    }
  if (i.facts.length)
    await requestInsights({ report: i.report, periodKey: i.periodKey, scopeKey: i.scopeKey, dataHash: hash }).catch(
      () => false
    )
  return { status: 'preparing', fallback: fallbackFacts(i.facts) }
}
