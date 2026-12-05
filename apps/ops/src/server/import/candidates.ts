import 'server-only'
import { parseIndusQ } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { recordImported } from './provenance'
import type { CandidateInput, ImportEntity, Materialiser, Tx } from './types'

/**
 * Import candidates (S20-T02a, boards 118–120). Nothing reaches the live tables until a person accepts it.
 *
 * - upsertCandidate keys on (job, entity, source system, source key). A re-read refreshes the payload and evidence
 *   of a pending candidate and leaves a decided one alone, so a resume or a re-run never undoes a decision.
 * - Bulk accept takes Sure rows only; asking it for a Likely or Unsure row is refused. Each of those needs its own
 *   decision (accept with a choice, merge, fix, skip).
 * - Accepting materialises the record through the owning domain service (registered per entity), writes one
 *   imported_record row per live record, and marks the candidate accepted, in one transaction per chunk of 500.
 */
const materialisers = new Map<ImportEntity, Materialiser>()

export function registerMaterialiser(entity: ImportEntity, fn: Materialiser): void {
  materialisers.set(entity, fn)
}

export function hasMaterialiser(entity: ImportEntity): boolean {
  return materialisers.has(entity)
}

export async function upsertCandidate(
  c: CandidateInput,
  db: Pick<Tx, 'importCandidate'> = opsDb
): Promise<string> {
  const key = {
    jobId: c.jobId,
    entity: c.entity,
    sourceSystem: c.sourceSystem,
    sourceKey: c.sourceKey,
  }
  const existing = await db.importCandidate.findUnique({
    where: { jobId_entity_sourceSystem_sourceKey: key },
    select: { id: true, status: true },
  })
  if (existing) {
    if (existing.status === 'pending')
      await db.importCandidate.update({
        where: { id: existing.id },
        data: {
          payload: c.payload,
          confidence: c.confidence,
          ...(c.evidence !== undefined ? { evidence: c.evidence } : {}),
          ...(c.flags !== undefined ? { flags: c.flags } : {}),
        },
      })
    return existing.id
  }
  const row = await db.importCandidate.create({
    data: {
      ...key,
      payload: c.payload,
      confidence: c.confidence,
      ...(c.evidence !== undefined ? { evidence: c.evidence } : {}),
      ...(c.flags !== undefined ? { flags: c.flags } : {}),
    },
    select: { id: true },
  })
  return row.id
}

export const ACCEPT_CHUNK = 500
/** A chunk of 500 materialisations needs longer than the default 10 s. */
const CHUNK_TX = { maxWait: 20_000, timeout: 60_000 } as const

type Loaded = Awaited<ReturnType<typeof loadCandidates>>[number]

async function loadCandidates(
  db: Pick<Tx, 'importCandidate'>,
  where: Prisma.ImportCandidateWhereInput
) {
  return db.importCandidate.findMany({
    where,
    orderBy: { id: 'asc' },
    take: ACCEPT_CHUNK,
    select: {
      id: true,
      jobId: true,
      entity: true,
      sourceSystem: true,
      sourceKey: true,
      payload: true,
      confidence: true,
      status: true,
      mergeWithId: true,
    },
  })
}

async function materialiseOne(
  tx: Tx,
  c: Loaded,
  userId: string,
  choice: Record<string, unknown> | null,
  status: 'accepted' | 'merged' | 'fixed' = 'accepted'
): Promise<void> {
  const fn = materialisers.get(c.entity)
  if (!fn)
    throw new SafeError(`Accepting ${c.entity.replace('_', ' ')} records is not available yet.`)
  const records = await fn(tx, c, { jobId: c.jobId, userId, choice })
  await recordImported(
    tx,
    c.jobId,
    c.sourceSystem,
    c.sourceKey,
    records.filter((r) => !r.existing)
  )
  const first = records[0]
  await tx.importCandidate.update({
    where: { id: c.id },
    data: {
      status,
      decidedById: userId,
      decidedAt: new Date(),
      ...(first ? { targetType: first.recordType, targetId: first.recordId } : {}),
    },
  })
  if (c.entity === 'enquiry' && first?.recordType === 'enquiry')
    await acceptMatchedQuotations(tx, c, first.recordId, userId)
}

/**
 * Board 119 shows a quotation on its enquiry's row (same enquiry key, or an INDUS/Q the enquiry's mail names) and
 * hides it from the list, so accepting the enquiry is the decision for both: each matched pending quotation is
 * accepted onto that enquiry. One already in Operations is marked merged into it instead. (2026-12-05: matched
 * quotations used to stay pending with no way to accept them.)
 */
async function acceptMatchedQuotations(
  tx: Tx,
  c: Loaded,
  enquiryId: string,
  userId: string
): Promise<void> {
  const numbers = ((c.payload as { indusQ?: unknown } | null)?.indusQ ?? []) as unknown[]
  const quotes = await tx.importCandidate.findMany({
    where: {
      jobId: c.jobId,
      entity: 'quotation',
      status: 'pending',
      OR: [
        { payload: { path: ['enquiryKey'], equals: c.sourceKey } },
        ...numbers
          .filter((x): x is string => typeof x === 'string')
          .map((x) => ({ payload: { path: ['number'], equals: x } })),
      ],
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      jobId: true,
      entity: true,
      sourceSystem: true,
      sourceKey: true,
      payload: true,
      confidence: true,
      status: true,
      mergeWithId: true,
    },
  })
  for (const q of quotes) {
    const number = parseIndusQ(String((q.payload as { number?: unknown }).number ?? ''))?.canonical
    const there = number
      ? await tx.quotation.findUnique({ where: { number }, select: { id: true } })
      : null
    if (there) {
      await tx.importCandidate.update({
        where: { id: q.id },
        data: {
          status: 'merged',
          decidedById: userId,
          decidedAt: new Date(),
          targetType: 'quotation',
          targetId: there.id,
        },
      })
      continue
    }
    await materialiseOne(tx, q, userId, { enquiryId })
  }
}

/**
 * Accept candidates in bulk: either the listed ids, or every pending Sure candidate of an entity. Only Sure rows;
 * a listed Likely or Unsure id refuses the whole request. Returns how many were accepted in this chunk and whether
 * more remain (the caller loops, or queues ops/import.accept.requested for big lists).
 */
export async function acceptCandidates(input: {
  jobId: string
  entity: ImportEntity
  ids?: readonly string[]
  userId: string
}): Promise<{ accepted: number; more: boolean }> {
  if (input.ids?.length) {
    const notSure = await opsDb.importCandidate.count({
      where: { id: { in: [...input.ids] }, jobId: input.jobId, confidence: { not: 'sure' } },
    })
    if (notSure)
      throw new SafeError('Only Sure rows can be accepted together. Decide the others one by one.')
  }
  const where: Prisma.ImportCandidateWhereInput = {
    jobId: input.jobId,
    entity: input.entity,
    status: 'pending',
    confidence: 'sure',
    ...(input.ids?.length ? { id: { in: [...input.ids] } } : {}),
  }
  const rows = await loadCandidates(opsDb, where)
  if (!rows.length) return { accepted: 0, more: false }
  await opsDb.$transaction(async (tx) => {
    for (const c of rows) await materialiseOne(tx, c, input.userId, null)
  }, CHUNK_TX)
  const more = (await opsDb.importCandidate.count({ where })) > 0
  return { accepted: rows.length, more }
}

export type Decision =
  | { kind: 'accept'; choice?: Record<string, unknown> }
  | { kind: 'skip'; reason?: string }
  | { kind: 'merge'; withCandidateId: string }
  | { kind: 'fix'; choice: Record<string, unknown> }

/**
 * One candidate's decision. A Likely or Unsure candidate is accepted only with an explicit choice where its flags
 * ask for one (an interpretation, a status, a merge target); values are chosen, never retyped.
 */
export async function decideCandidate(input: {
  id: string
  decision: Decision
  userId: string
}): Promise<{ status: string }> {
  return opsDb.$transaction(async (tx) => {
    const [c] = await loadCandidates(tx, { id: input.id })
    if (!c) throw new SafeError('That record is no longer in the review list.')
    if (c.status !== 'pending') throw new SafeError('Someone already decided this record.')
    const d = input.decision
    if (d.kind === 'skip') {
      await tx.importCandidate.update({
        where: { id: c.id },
        data: { status: 'skipped', decidedById: input.userId, decidedAt: new Date() },
      })
      return { status: 'skipped' }
    }
    if (d.kind === 'merge') {
      const target = await tx.importCandidate.findFirst({
        where: { id: d.withCandidateId, jobId: c.jobId, entity: c.entity },
        select: { id: true },
      })
      if (!target) throw new SafeError('Pick a record of the same kind to merge with.')
      await tx.importCandidate.update({ where: { id: c.id }, data: { mergeWithId: target.id } })
      await materialiseOne(
        tx,
        { ...c, mergeWithId: target.id },
        input.userId,
        { mergeWith: target.id },
        'merged'
      )
      return { status: 'merged' }
    }
    const flags = await tx.importCandidate.findUnique({
      where: { id: c.id },
      select: { flags: true },
    })
    const ask = (flags?.flags as { ask?: unknown } | null)?.ask
    const needsChoice = Array.isArray(ask) && ask.length > 0 && c.entity !== 'part'
    const choice = d.kind === 'fix' ? d.choice : (d.choice ?? null)
    if (needsChoice && !choice) throw new SafeError('Choose one of the readings first.')
    await materialiseOne(tx, c, input.userId, choice, d.kind === 'fix' ? 'fixed' : 'accepted')
    return { status: d.kind === 'fix' ? 'fixed' : 'accepted' }
  }, TX_OPTIONS)
}

/** Pending counts by confidence, for the review headers ("1,204 proposed · 980 Sure · 224 to check"). */
export async function candidateCounts(jobId: string, entity: ImportEntity) {
  const rows = await opsDb.importCandidate.groupBy({
    by: ['status', 'confidence'],
    where: { jobId, entity },
    _count: { _all: true },
  })
  const out = { proposed: 0, sure: 0, toCheck: 0, decided: 0 }
  for (const r of rows) {
    out.proposed += r._count._all
    if (r.status !== 'pending') out.decided += r._count._all
    else if (r.confidence === 'sure') out.sure += r._count._all
    else out.toCheck += r._count._all
  }
  return out
}
