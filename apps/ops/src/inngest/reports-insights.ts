import {
  generateInsights,
  hasInsight,
  loadReportFacts,
  REPORT_INSIGHTS_REQUESTED,
  storeInsights,
  dataHashOf,
  type InsightReport,
} from '../server/reports/insights'
import { defineOpsFunction } from './define'

/**
 * ops.reports.insights (S33-T03/T04): `ops/report.insights.requested` { report, periodKey, scopeKey }. Loads the
 * facts (database), asks the model over the facts only (no connection held), keeps the verified insights and
 * stores them under the facts' hash. One at a time across the account; skipped while the Assistant is paused (the
 * page shows the facts meanwhile and asks again later). The event id dedupes a day per data hash.
 */
export const reportsInsights = defineOpsFunction(
  {
    id: 'ops.reports.insights',
    lane: 'bulk',
    perKey: { key: '"reports"', limit: 1 },
    retries: 1,
    pause: 'skip',
  },
  { event: REPORT_INSIGHTS_REQUESTED },
  async ({ event, step }) => {
    const report = String(event.data.report) as InsightReport
    if (report !== 'winloss' && report !== 'pipeline') return { skipped: 'unknown report' }
    const scope = {
      report,
      periodKey: String(event.data.periodKey),
      scopeKey: String(event.data.scopeKey),
    }
    const loaded = await step.run('facts', async () => {
      const f = await loadReportFacts(scope)
      return {
        ...f,
        dataHash: dataHashOf(f.facts),
        exists: await hasInsight({ ...scope, dataHash: dataHashOf(f.facts) }),
      }
    })
    if (loaded.exists) return { skipped: 'already written' }
    const out = await step.run('model', () =>
      generateInsights({ ...scope, facts: loaded.facts, deniedNames: loaded.deniedNames })
    )
    if (out.status !== 'stored') return { status: out.status }
    const id = await step.run('write', () =>
      storeInsights({
        ...scope,
        facts: loaded.facts,
        insights: out.insights,
        aiCallId: out.aiCallId,
      })
    )
    return { stored: id, kept: out.insights.length, dropped: out.dropped.length }
  }
)
