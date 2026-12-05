import 'server-only'
import { opsDb, Prisma, type $Enums } from '@indus/ops-db'
import {
  type HistoryMonths,
  importExclusionsSchema,
  legacyDeltaSince,
  IMPORT_SOURCES,
  type ImportExclusions,
  type ImportSourceKey,
} from '@indus/ops-core'
import { emitEvent } from '../../inngest/emit'
import { env } from '../../lib/env'
import { SafeError } from '../../lib/safe-message'
import { getSetting } from '../settings/get'
import { confirmationFresh } from './pooler-guard'
import { writeStages } from './stages'

/**
 * History import jobs (S20-T02a, ADR-08; boards 116, 117, 121). The verbs board 116–121 and the Inngest functions
 * call. A job is created as a draft (board 81 may create one before the mailboxes are connected), started from
 * board 116, paused and resumed from 117, re-run as an incremental job and undone from 121.
 *
 * Nothing here sends anything to anyone. The import reads mail through the backfill path (origin 'backfill') and
 * Zoho read-only; every proposed record is a candidate until a person accepts it.
 */
export const IMPORT_REQUESTED = 'ops/import.requested' as const
export const IMPORT_PAUSED = 'ops/import.paused' as const
export const IMPORT_UNDO_REQUESTED = 'ops/import.undo.requested' as const

const ACTIVE = ['running', 'paused'] as const

export async function createImportJob(input: {
  sources: readonly ImportSourceKey[]
  monthsBack: HistoryMonths
  exclusions?: ImportExclusions
  budgetUsd?: number
  userId: string
  draftKey?: string
}): Promise<{ id: string }> {
  const sources = [...new Set(input.sources)].filter((s) =>
    (IMPORT_SOURCES as readonly string[]).includes(s)
  )
  if (!sources.length) throw new SafeError('Choose at least one source.')
  if (input.draftKey) {
    const existing = await opsDb.importJob.findFirst({
      where: { draftKey: input.draftKey },
      select: { id: true },
    })
    if (existing) return existing
  }
  const budget = input.budgetUsd ?? (await getSetting('history_import')).budgetUsd
  const exclusions = importExclusionsSchema.parse(input.exclusions ?? {})
  const job = await opsDb.importJob.create({
    data: {
      sources: sources as ImportSourceKey[],
      monthsBack: input.monthsBack,
      exclusions: exclusions as Prisma.InputJsonValue,
      budgetUsd: new Prisma.Decimal(budget),
      status: 'draft',
      kind: 'full',
      createdById: input.userId,
      ...(input.draftKey ? { draftKey: input.draftKey } : {}),
    },
    select: { id: true },
  })
  return job
}

export async function updateImportDraft(
  jobId: string,
  input: {
    sources?: readonly ImportSourceKey[]
    monthsBack?: HistoryMonths
    exclusions?: ImportExclusions
    budgetUsd?: number
  }
): Promise<void> {
  const r = await opsDb.importJob.updateMany({
    where: { id: jobId, status: 'draft' },
    data: {
      ...(input.sources ? { sources: [...new Set(input.sources)] as ImportSourceKey[] } : {}),
      ...(input.monthsBack ? { monthsBack: input.monthsBack } : {}),
      ...(input.exclusions
        ? { exclusions: importExclusionsSchema.parse(input.exclusions) as Prisma.InputJsonValue }
        : {}),
      ...(input.budgetUsd !== undefined ? { budgetUsd: new Prisma.Decimal(input.budgetUsd) } : {}),
    },
  })
  if (!r.count)
    throw new SafeError('This import has already started; change it from the progress page.')
}

/**
 * Board 116's exclusions. The Helper edits sender rules only; the never-import list is the Owner's and is kept as it
 * was when a Helper saves.
 */
export async function updateImportExclusions(
  jobId: string,
  input: {
    senderRules: ImportExclusions['senderRules']
    neverImport?: string[]
    neverImportDomains?: string[]
    isOwner: boolean
  }
): Promise<{ rules: number; neverImport: number }> {
  const job = await opsDb.importJob.findUnique({
    where: { id: jobId },
    select: { exclusions: true },
  })
  const current = importExclusionsSchema.parse(job?.exclusions ?? {})
  const next = importExclusionsSchema.parse({
    senderRules: input.senderRules,
    neverImport: input.isOwner ? (input.neverImport ?? current.neverImport) : current.neverImport,
    neverImportDomains: input.isOwner
      ? (input.neverImportDomains ?? current.neverImportDomains)
      : current.neverImportDomains,
  })
  await updateImportDraft(jobId, { exclusions: next })
  return {
    rules: next.senderRules.length,
    neverImport: next.neverImport.length + next.neverImportDomains.length,
  }
}

/** The tick on board 116: "No storefront deploy or IndexNow submission in the last hour". */
export async function confirmImportWindow(jobId: string): Promise<void> {
  await opsDb.importJob.update({ where: { id: jobId }, data: { startConfirmedAt: new Date() } })
}

export async function startImportJob(jobId: string, userId: string): Promise<{ id: string }> {
  const running = await opsDb.importJob.findFirst({
    where: { status: { in: [...ACTIVE] }, id: { not: jobId } },
    select: { id: true },
  })
  if (running)
    throw new SafeError('Another history import is running. Open it, or wait until it finishes.')
  const job = await opsDb.importJob.findUnique({
    where: { id: jobId },
    select: { status: true, sources: true, kind: true, startConfirmedAt: true },
  })
  if (!job) throw new SafeError('That import no longer exists.')
  if (job.status !== 'draft') return { id: jobId }
  if (!confirmationFresh(job.startConfirmedAt))
    throw new SafeError(
      'Tick "No storefront deploy or IndexNow submission in the last hour" first.'
    )
  await opsDb.$transaction(async (tx) => {
    const stages = await writeStages(
      tx,
      jobId,
      job.sources as ImportSourceKey[],
      job.kind as 'full'
    )
    if (!stages) throw new SafeError('Choose at least one source.')
    await tx.importJob.update({
      where: { id: jobId },
      data: { status: 'running', startedAt: new Date(), startedById: userId },
    })
  })
  await emitEvent({ name: IMPORT_REQUESTED, id: `import:${jobId}`, data: { jobId } })
  return { id: jobId }
}

export async function pauseImportJob(jobId: string): Promise<void> {
  const r = await opsDb.importJob.updateMany({
    where: { id: jobId, status: 'running' },
    data: { status: 'paused', pausedAt: new Date(), pausedReason: 'person' },
  })
  if (r.count) await emitEvent({ name: IMPORT_PAUSED, data: { jobId } })
}

export async function resumeImportJob(jobId: string): Promise<void> {
  const job = await opsDb.importJob.findUnique({
    where: { id: jobId },
    select: { status: true, pausedReason: true, costUsd: true, reservedUsd: true, budgetUsd: true },
  })
  if (job?.status !== 'paused') return
  if (job.pausedReason === 'budget' && job.costUsd.plus(job.reservedUsd).gte(job.budgetUsd))
    throw new SafeError('The one-time budget is used. Raise it first, or review what was found.')
  await opsDb.$transaction([
    opsDb.importJob.update({
      where: { id: jobId },
      data: { status: 'running', pausedAt: null, pausedReason: null },
    }),
    opsDb.importStage.updateMany({
      where: { jobId, status: 'paused' },
      data: { status: 'running' },
    }),
  ])
  // A new event id per resume: the function's per-job concurrency keeps it to one run.
  await emitEvent({ name: IMPORT_REQUESTED, id: `import:${jobId}:${Date.now()}`, data: { jobId } })
}

/** Board 117 "Retry stage": a failed or paused stage runs again from its stored cursor. */
export async function retryImportStage(jobId: string, stageKey: string): Promise<void> {
  await opsDb.importStage.updateMany({
    where: { jobId, key: stageKey, status: { in: ['failed', 'paused'] } },
    data: { status: 'running' },
  })
  const job = await opsDb.importJob.findUnique({ where: { id: jobId }, select: { status: true } })
  if (job?.status === 'paused') return resumeImportJob(jobId)
  if (job?.status === 'running')
    await emitEvent({
      name: IMPORT_REQUESTED,
      id: `import:${jobId}:retry:${Date.now()}`,
      data: { jobId },
    })
}

/** Raise a job's one-time budget (Owner). */
export async function raiseImportBudget(jobId: string, budgetUsd: number): Promise<void> {
  if (!(budgetUsd > 0 && budgetUsd <= 1000))
    throw new SafeError('Give a budget between USD 1 and 1,000.')
  await opsDb.importJob.update({
    where: { id: jobId },
    data: { budgetUsd: new Prisma.Decimal(budgetUsd) },
  })
}

/**
 * Run again (board 121): a new incremental job over the same sources, reading only what is newer than the
 * parent's run. Earlier decisions are kept: a candidate with the same source key that the parent decided is
 * created already decided (see `carryDecisions`).
 */
export async function rerunImportJob(parentId: string, userId: string): Promise<{ id: string }> {
  const parent = await opsDb.importJob.findUnique({
    where: { id: parentId },
    select: {
      sources: true,
      monthsBack: true,
      exclusions: true,
      budgetUsd: true,
      status: true,
      startedAt: true,
    },
  })
  if (!parent) throw new SafeError('That import no longer exists.')
  if (parent.status === 'running' || parent.status === 'paused')
    throw new SafeError('Wait until this import finishes before running it again.')
  const job = await opsDb.importJob.create({
    data: {
      sources: parent.sources,
      monthsBack: parent.monthsBack,
      exclusions: parent.exclusions as Prisma.InputJsonValue,
      budgetUsd: parent.budgetUsd,
      status: 'draft',
      kind: 'incremental',
      parentJobId: parentId,
      createdById: userId,
    },
    select: { id: true },
  })
  return job
}

/**
 * The final legacy delta (S21-T02, ADR-26 step 3; checklist step 3): a draft job of kind legacy_delta reading only
 * the old admin, chained to the last job that read it so its decisions carry over (the review shows only what is
 * new). Its window starts a day before that job finished (`legacyDeltaSince`), recorded on the job for the screens.
 * Refused once the old-admin connection is gone (OPS_IMPORT_DATABASE_URL is removed after the cutover).
 */
export async function startLegacyDeltaImport(
  userId: string,
  deps: { legacyUrl?: string | undefined } = {}
): Promise<{ id: string; since: string | null }> {
  const url = 'legacyUrl' in deps ? deps.legacyUrl : env().OPS_IMPORT_DATABASE_URL
  if (!url)
    throw new SafeError(
      'The old admin connection is not set up, or was removed after the cutover. Nothing to read.'
    )
  const running = await opsDb.importJob.findFirst({
    where: { status: { in: [...ACTIVE] } },
    select: { id: true },
  })
  if (running)
    throw new SafeError('Another history import is running. Open it, or wait until it finishes.')
  const last = await opsDb.importJob.findFirst({
    where: { sources: { has: 'legacy_admin' }, status: { in: ['reviewing', 'finished'] } },
    orderBy: { finishedAt: 'desc' },
    select: { id: true, finishedAt: true, monthsBack: true, exclusions: true, budgetUsd: true },
  })
  const since = legacyDeltaSince(last?.finishedAt ?? null)
  const budget = last
    ? last.budgetUsd
    : new Prisma.Decimal((await getSetting('history_import')).budgetUsd)
  const job = await opsDb.importJob.create({
    data: {
      sources: ['legacy_admin'],
      monthsBack: last?.monthsBack ?? 24,
      exclusions: (last?.exclusions ?? {}) as Prisma.InputJsonValue,
      budgetUsd: budget,
      status: 'draft',
      kind: 'legacy_delta',
      parentJobId: last?.id ?? null,
      createdById: userId,
      counters: { deltaSince: since?.toISOString() ?? null } as Prisma.InputJsonValue,
    },
    select: { id: true },
  })
  return { id: job.id, since: since?.toISOString() ?? null }
}

/** The decisions a re-run inherits: the parent chain's decided candidates by (entity, source system, source key). */
export async function inheritedDecision(
  jobId: string,
  key: { entity: $Enums.ImportEntity; sourceSystem: $Enums.ImportSource; sourceKey: string }
): Promise<{ status: string; targetId: string | null } | null> {
  const job = await opsDb.importJob.findUnique({
    where: { id: jobId },
    select: { parentJobId: true },
  })
  let parent = job?.parentJobId ?? null
  for (let depth = 0; parent && depth < 10; depth += 1) {
    const hit = await opsDb.importCandidate.findFirst({
      where: {
        jobId: parent,
        entity: key.entity,
        sourceSystem: key.sourceSystem,
        sourceKey: key.sourceKey,
        status: { not: 'pending' },
      },
      select: { status: true, targetId: true },
    })
    if (hit) return hit
    parent =
      (await opsDb.importJob.findUnique({ where: { id: parent }, select: { parentJobId: true } }))
        ?.parentJobId ?? null
  }
  return null
}

export async function requestUndoImport(jobId: string): Promise<void> {
  const job = await opsDb.importJob.findUnique({ where: { id: jobId }, select: { status: true } })
  if (!job) throw new SafeError('That import no longer exists.')
  if (job.status === 'running' || job.status === 'paused')
    throw new SafeError('Stop the import before undoing it.')
  if (job.status === 'undone') return
  await emitEvent({ name: IMPORT_UNDO_REQUESTED, id: `import-undo:${jobId}`, data: { jobId } })
}

/** Board 121's first open moves a reviewing job to finished (Today's first-morning card reads it). */
export async function markSummaryOpened(jobId: string): Promise<void> {
  await opsDb.importJob.updateMany({
    where: { id: jobId, status: 'reviewing' },
    data: { status: 'finished' },
  })
}
