import 'server-only'
import { opsDb } from '@indus/ops-db'
import { importExclusionsSchema } from '@indus/ops-core'
import { undoPreview } from './undo'

/**
 * Board 121 · Import summary (S20-T06). Totals from imported_record (what this job created and still holds), what was
 * skipped and why, what is still to review with deep links, the cost against the one-time budget (and the ai_call
 * total for the job), the read range and sources, and the states the job went through.
 */
export async function importSummary(jobId: string) {
  const job = await opsDb.importJob.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      status: true,
      monthsBack: true,
      sources: true,
      exclusions: true,
      counters: true,
      costUsd: true,
      budgetUsd: true,
      finishedAt: true,
      undoneAt: true,
      parentJobId: true,
      kind: true,
    },
  })
  if (!job) return null
  const [recs, pending, skipped, merged, aiCost, stages, companyIds] = await Promise.all([
    opsDb.importedRecord.groupBy({
      by: ['recordType'],
      where: { jobId, undoneAt: null },
      _count: { _all: true },
    }),
    opsDb.importCandidate.groupBy({
      by: ['entity'],
      where: { jobId, status: 'pending' },
      _count: { _all: true },
    }),
    opsDb.importCandidate.count({
      where: {
        jobId,
        entity: 'company',
        status: 'skipped',
        payload: { path: ['type'], equals: 'not_a_company' },
      },
    }),
    opsDb.importCandidate.count({ where: { jobId, status: 'merged' } }),
    opsDb.aiCall.aggregate({ where: { importJobId: jobId }, _sum: { costUsd: true } }),
    opsDb.importStage.findMany({ where: { jobId }, select: { key: true, status: true } }),
    opsDb.importedRecord.findMany({
      where: { jobId, recordType: 'company', undoneAt: null },
      select: { recordId: true },
      take: 10_000,
    }),
  ])
  const n = (t: string) => recs.find((r) => r.recordType === t)?._count._all ?? 0
  const p = (e: string) => pending.find((r) => r.entity === e)?._count._all ?? 0
  const suppliers = await opsDb.company.count({
    where: { isSupplier: true, id: { in: companyIds.map((c) => c.recordId) } },
  })
  const c = (job.counters as Record<string, unknown> | null) ?? {}
  const x = importExclusionsSchema.parse(job.exclusions ?? {})
  return {
    job: {
      id: job.id,
      status: job.status,
      finishedAt: job.finishedAt?.toISOString() ?? null,
      undoneAt: job.undoneAt?.toISOString() ?? null,
      monthsBack: job.monthsBack,
      sources: job.sources,
      kind: job.kind,
    },
    created: {
      clients: n('company') - suppliers,
      suppliers,
      enquiries: n('enquiry'),
      quotations: n('quotation'),
      prices: n('supplier_quote_line'),
      parts: n('part'),
      orders: p('order') === 0 ? Number(c.zohoInvoices ?? 0) : 0,
      invoices: Number(c.zohoInvoices ?? 0),
    },
    skipped: {
      senders: Number(c.skippedSenders ?? 0),
      neverImport: x.neverImport.length + x.neverImportDomains.length,
      notACompany: skipped,
      duplicates: merged,
    },
    toReview: {
      companies: p('company'),
      enquiries: p('enquiry') + p('quotation'),
      prices: p('part'),
    },
    cost: {
      usd: Number(job.costUsd),
      budget: Number(job.budgetUsd),
      aiCalls: Number(aiCost._sum.costUsd ?? 0),
    },
    states: {
      zohoWaited: stages.some(
        (s) => s.key === 'matching_zoho' && (s.status === 'paused' || s.status === 'failed')
      ),
      partial: stages.some(
        (s) => s.key !== 'ready_to_review' && s.status !== 'done' && s.status !== 'skipped'
      ),
      percent: Number(c.percent ?? 0),
    },
    undo: await undoPreview(jobId),
  }
}
export type ImportSummary = NonNullable<Awaited<ReturnType<typeof importSummary>>>
