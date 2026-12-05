import 'server-only'
import { opsDb } from '@indus/ops-db'
import {
  type HistoryMonths,
  toHistoryMonths,
  ETA_WINDOW_MS,
  estimateFinish,
  exclusionSummary,
  importExclusionsSchema,
  type ImportExclusions,
  type ImportSourceKey,
} from '@indus/ops-core'
import type { OpsUser } from '../lib/access-core'
import { getSetting } from '../server/settings/get'
import { droppedFolders } from '../server/import/uploads'

/**
 * Board 116 · Import setup (S20-T03). The active job (a running or paused job sends the page to its progress), the
 * draft being set up, its exclusions (the never-import addresses to the Owner only: the Helper sees a count), the
 * folders dropped so far, the budget and whether an earlier import already read the old admin.
 */
export type ImportSetupData = {
  activeJobId: string | null
  draft: {
    id: string | null
    sources: ImportSourceKey[]
    monthsBack: HistoryMonths
    budgetUsd: number
    exclusions: { senderRules: ImportExclusions['senderRules']; neverImport: string[]; neverImportDomains: string[] } | null
    ruleCount: number
    neverCount: number
    folders: Array<{ folder: string; files: number }>
  }
  previousLegacy: { at: string } | null
  isOwner: boolean
}

const DEFAULT_SOURCES: ImportSourceKey[] = ['gmail_sales', 'gmail_purchase', 'zoho_books', 'legacy_admin']

export async function getImportSetup(user: OpsUser): Promise<ImportSetupData> {
  const [active, draft, prevLegacy, defaults] = await Promise.all([
    opsDb.importJob.findFirst({ where: { status: { in: ['running', 'paused'] } }, orderBy: { createdAt: 'desc' }, select: { id: true } }),
    opsDb.importJob.findFirst({
      where: { status: 'draft' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, sources: true, monthsBack: true, budgetUsd: true, exclusions: true },
    }),
    opsDb.importJob.findFirst({
      where: { sources: { has: 'legacy_admin' }, status: { in: ['reviewing', 'finished'] } },
      orderBy: { finishedAt: 'desc' },
      select: { finishedAt: true },
    }),
    getSetting('history_import'),
  ])
  const isOwner = user.role === 'owner'
  const x = importExclusionsSchema.parse(draft?.exclusions ?? {})
  const sum = exclusionSummary(x)
  return {
    activeJobId: active?.id ?? null,
    draft: {
      id: draft?.id ?? null,
      sources: (draft?.sources as ImportSourceKey[] | undefined) ?? DEFAULT_SOURCES,
      monthsBack: toHistoryMonths(draft ? draft.monthsBack : defaults.monthsDefault),
      budgetUsd: draft ? Number(draft.budgetUsd) : defaults.budgetUsd,
      exclusions: isOwner ? { senderRules: x.senderRules, neverImport: x.neverImport, neverImportDomains: x.neverImportDomains } : null,
      ruleCount: sum.rules,
      neverCount: sum.neverImport,
      folders: draft ? await droppedFolders(draft.id) : [],
    },
    previousLegacy: prevLegacy?.finishedAt ? { at: prevLegacy.finishedAt.toISOString() } : null,
    isOwner,
  }
}

// ── Board 117 · Import progress ─────────────────────────────────────────────────────────────────────────

export type ImportProgressData = {
  id: string
  status: 'draft' | 'running' | 'paused' | 'reviewing' | 'finished' | 'undone' | 'failed'
  pausedReason: string | null
  percent: number
  stages: Array<{ key: string; label: string; status: string; done: number; total: number | null; note: string | null }>
  counters: { clients: number; suppliers: number; enquiries: number; quotations: number; prices: number }
  spentUsd: number
  budgetUsd: number
  startedAt: string | null
  startedBy: string | null
  finishAt: number | null
  workingOutTime: boolean
  errors: Array<{ source: string; count: number; last: string }>
  liveKey: string
}

const STAGE_NOTE: Record<string, (c: Record<string, unknown>, done: number, total: number | null) => string | null> = {
  finding_companies: (_c, done, total) => (total ? null : `${done.toLocaleString('en-US')} threads`),
  reading_attachments: (c) => (typeof c.filesRead === 'number' ? `${c.filesRead} files` : null),
}

export async function getImportProgress(jobId: string): Promise<ImportProgressData | null> {
  const job = await opsDb.importJob.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      status: true,
      pausedReason: true,
      counters: true,
      costUsd: true,
      budgetUsd: true,
      startedAt: true,
      startedById: true,
      stages: { orderBy: { position: 'asc' }, select: { key: true, label: true, status: true, done: true, total: true } },
    },
  })
  if (!job) return null
  const c = (job.counters as Record<string, unknown> | null) ?? {}
  const num = (k: string) => (typeof c[k] === 'number' ? (c[k] as number) : 0)
  const samples = (c.samples as Array<{ at: number; pct: number }> | undefined) ?? []
  const started = job.startedAt?.getTime() ?? Date.now()
  const starter = job.startedById ? await opsDb.user.findUnique({ where: { id: job.startedById }, select: { name: true } }) : null
  const errors = (c.errors as Record<string, { count: number; last: string }> | undefined) ?? {}
  return {
    id: job.id,
    status: job.status,
    pausedReason: job.pausedReason,
    percent: num('percent'),
    stages: job.stages.map((s) => ({ ...s, note: STAGE_NOTE[s.key]?.(c, s.done, s.total) ?? null })),
    counters: {
      clients: num('clientsFound'),
      suppliers: num('suppliersFound'),
      enquiries: num('enquiriesFound'),
      quotations: num('quotationsFound'),
      prices: num('pricesFound'),
    },
    spentUsd: Number(job.costUsd),
    budgetUsd: Number(job.budgetUsd),
    startedAt: job.startedAt?.toISOString() ?? null,
    startedBy: starter?.name.split(/\s+/)[0] ?? null,
    finishAt: job.status === 'running' ? estimateFinish(samples, Date.now(), started) : null,
    workingOutTime: job.status === 'running' && Date.now() - started < ETA_WINDOW_MS,
    errors: Object.entries(errors).map(([source, e]) => ({ source, count: e.count, last: e.last })),
    liveKey: `record:import:${job.id}`,
  }
}
