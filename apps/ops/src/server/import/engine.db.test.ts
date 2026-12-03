import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S20-T02a on the local database: the import engine with fake stage handlers and a fake company materialiser.
 *   candidates   Sure in bulk accepted, a listed Likely refused; one imported_record per accepted record; a re-read
 *                keeps a decision
 *   provenance   writeTracked by a person marks the record touched; the import's own writes do not
 *   undo         removes untouched records, keeps a touched one and one another record uses, reports both
 *   budget       a reservation past the one-time budget pauses the job; the monthly ai_budget is untouched
 *   stages       a page persists its cursor before returning; pause stops at the next step; resume continues from
 *                the stored cursor and reads nothing twice; a busy pooler waits
 *   re-run       an incremental child job inherits the parent's decisions
 *   effect rule  an outbound email about an untouched imported enquiry is refused by the gate check; once a person
 *                changed it, it is not
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
  withScope: () => undefined,
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
const h = vi.hoisted(() => ({
  emitted: [] as Array<{ name: string; data: Record<string, unknown> }>,
  notices: [] as string[],
}))
vi.mock('../../inngest/emit', () => ({
  emitEvent: async (e: { name: string; data: Record<string, unknown> }) => (
    h.emitted.push(e),
    true
  ),
  emitEventOrThrow: async (e: { name: string; data: Record<string, unknown> }) =>
    void h.emitted.push(e),
}))
vi.mock('../notify/raise', () => ({
  raiseNotification: async (n: { title: string }) => (h.notices.push(n.title), { created: 1 }),
}))

const { opsDb, PrismaClient } = await import('@indus/ops-db')
const su = new PrismaClient({ datasourceUrl: SUPER })
const svc = await import('./service')
const cand = await import('./candidates')
const stages = await import('./stages')
const undo = await import('./undo')
const budget = await import('./budget')
const prov = await import('./provenance')
const { writeTracked } = await import('../assistant/write-tracked')

const TAG = `imp${Date.now()}`

describe.skipIf(!DB_URL)('history import engine · local database', () => {
  let userId: string
  const jobs: string[] = []
  const companies: string[] = []

  beforeAll(async () => {
    userId = (
      await opsDb.user.findFirstOrThrow({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    ).id
    cand.registerMaterialiser('company', async (tx, c) => {
      const p = c.payload as { name: string }
      const co = await tx.company.create({
        data: { name: p.name, isClient: true, source: 'history_import' },
        select: { id: true },
      })
      companies.push(co.id)
      return [{ recordType: 'company', recordId: co.id }]
    })
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.importedRecord.deleteMany({ where: { jobId: { in: jobs } } })
      await t.importCandidate.deleteMany({ where: { jobId: { in: jobs } } })
      await t.importStage.deleteMany({ where: { jobId: { in: jobs } } })
      await t.outboundEmail.deleteMany({ where: { idempotencyKey: { startsWith: TAG } } })
      await t.enquiry.deleteMany({ where: { ref: { startsWith: 'ENQ-2098-' }, title: TAG } })
      await t.activityEvent.deleteMany({ where: { subjectId: { in: companies } } })
      await t.company.deleteMany({ where: { id: { in: companies } } })
      await t.importJob.deleteMany({ where: { id: { in: jobs } } })
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  async function job(
    over: {
      sources?: Array<'gmail_sales' | 'legacy_admin' | 'zoho_books'>
      budgetUsd?: number
    } = {}
  ) {
    const j = await svc.createImportJob({
      sources: over.sources ?? ['legacy_admin'],
      monthsBack: 24,
      userId,
      budgetUsd: over.budgetUsd ?? 25,
    })
    jobs.push(j.id)
    return j.id
  }

  async function candidate(jobId: string, n: number, confidence: 'sure' | 'likely' | 'unsure') {
    return cand.upsertCandidate({
      jobId,
      entity: 'company',
      sourceSystem: 'legacy_admin',
      sourceKey: `public.accounts:${TAG}-${n}`,
      payload: { name: `Example Valve Co ${TAG} ${n}` },
      confidence,
    })
  }

  it('accepts Sure in bulk, refuses a listed Likely, and records provenance once per record', async () => {
    const id = await job()
    const a = await candidate(id, 1, 'sure')
    const b = await candidate(id, 2, 'sure')
    const c = await candidate(id, 3, 'likely')
    await expect(
      cand.acceptCandidates({ jobId: id, entity: 'company', ids: [a, c], userId })
    ).rejects.toThrow('Only Sure rows')
    expect(await cand.acceptCandidates({ jobId: id, entity: 'company', userId })).toEqual({
      accepted: 2,
      more: false,
    })
    const rows = await opsDb.importedRecord.findMany({
      where: { jobId: id },
      select: { recordType: true, sourceKey: true },
    })
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => r.recordType === 'company')).toBe(true)
    expect(await cand.candidateCounts(id, 'company')).toEqual({
      proposed: 3,
      sure: 0,
      toCheck: 1,
      decided: 2,
    })
    // A re-read of a decided candidate keeps the decision.
    await cand.upsertCandidate({
      jobId: id,
      entity: 'company',
      sourceSystem: 'legacy_admin',
      sourceKey: `public.accounts:${TAG}-1`,
      payload: { name: 'changed' },
      confidence: 'unsure',
    })
    expect((await opsDb.importCandidate.findUniqueOrThrow({ where: { id: a } })).status).toBe(
      'accepted'
    )
    // The Likely one needs its own decision.
    expect(await cand.decideCandidate({ id: c, decision: { kind: 'skip' }, userId })).toEqual({
      status: 'skipped',
    })
    void b
  })

  it('a person’s change marks the record touched; undo removes the rest and keeps that one and one in use', async () => {
    const id = await job()
    for (const n of [11, 12, 13]) await candidate(id, n, 'sure')
    await cand.acceptCandidates({ jobId: id, entity: 'company', userId })
    const recs = await opsDb.importedRecord.findMany({
      where: { jobId: id },
      orderBy: { sourceKey: 'asc' },
    })
    const [touched, used, plain] = recs
    // The import's own write does not touch; a person's does.
    await opsDb.$transaction((tx) =>
      writeTracked(
        tx,
        {
          actor: { kind: 'import' },
          subjectType: 'company',
          subjectId: touched!.recordId,
          changes: [{ field: 'notes', before: null, after: 'x', kind: 'other' }],
        },
        async () => undefined
      )
    )
    expect(
      (await opsDb.importedRecord.findUniqueOrThrow({ where: { id: touched!.id } })).touchedAt
    ).toBeNull()
    await opsDb.$transaction((tx) =>
      writeTracked(
        tx,
        {
          actor: { kind: 'user', id: userId },
          subjectType: 'company',
          subjectId: touched!.recordId,
          changes: [{ field: 'notes', before: null, after: 'y', kind: 'other' }],
        },
        async (t) => t.company.update({ where: { id: touched!.recordId }, data: { notes: 'y' } })
      )
    )
    expect(
      (await opsDb.importedRecord.findUniqueOrThrow({ where: { id: touched!.id } })).touchedReason
    ).toBe('changed by a person')
    // Another record uses `used`: a contact the import did not create.
    await opsDb.contact.create({
      data: { companyId: used!.recordId, name: 'Test Buyer', email: `buyer@${TAG}.example.test` },
    })
    expect(await undo.undoPreview(id)).toEqual({ removable: 2, kept: 1 })
    let removed = 0
    for (const type of undo.UNDO_ORDER) removed += (await undo.undoStep(id, type)).removed
    expect(removed).toBe(1)
    const out = await undo.finishUndo(id)
    expect(out.removed).toBe(1)
    expect(out.kept.map((k) => k.reason).sort()).toEqual([
      'changed by a person',
      'in use by another record',
    ])
    expect(await opsDb.company.count({ where: { id: plain!.recordId } })).toBe(0)
    expect(
      await opsDb.company.count({ where: { id: { in: [touched!.recordId, used!.recordId] } } })
    ).toBe(2)
    await su.contact.deleteMany({ where: { companyId: used!.recordId } })
  })

  it('a reservation past the one-time budget pauses the job; the monthly budget is untouched', async () => {
    const id = await job({ budgetUsd: 1 })
    await opsDb.importJob.update({ where: { id }, data: { status: 'running' } })
    const before = await opsDb.aiBudget.findMany({
      select: { month: true, spentUsd: true, reservedUsd: true },
    })
    expect(await budget.reserveImportBudget(id, '0.6')).toBe(true)
    expect(await budget.reserveImportBudget(id, '0.6')).toBe(false)
    const j = await opsDb.importJob.findUniqueOrThrow({ where: { id } })
    expect(j).toMatchObject({ status: 'paused', pausedReason: 'budget' })
    expect(h.notices).toContain('History import paused: one-time budget reached')
    await budget.settleImportBudget(id, '0.6', '0.25')
    const settled = await opsDb.importJob.findUniqueOrThrow({ where: { id } })
    expect([settled.reservedUsd.toString(), settled.costUsd.toString()]).toEqual(['0', '0.25'])
    expect(
      await opsDb.aiBudget.findMany({ select: { month: true, spentUsd: true, reservedUsd: true } })
    ).toEqual(before)
    await opsDb.importJob.update({ where: { id }, data: { status: 'finished' } })
  })

  it('a page persists its cursor; pause stops; resume continues from the stored cursor; a busy pooler waits', async () => {
    const seen: number[] = []
    stages.registerStageHandler('finding_companies', async ({ cursor }) => {
      const at = Number((cursor as { at?: number } | null)?.at ?? 0)
      seen.push(at)
      return {
        done: at + 1,
        total: 3,
        cursor: { at: at + 1 },
        finished: at + 1 >= 3,
        counters: { companiesFound: 1 },
      }
    })
    for (const key of ['finding_enquiries', 'reading_attachments'] as const)
      stages.registerStageHandler(key, async () => ({
        done: 1,
        total: 1,
        cursor: null,
        finished: true,
      }))
    const id = await job({ sources: ['legacy_admin'] })
    await expect(svc.startImportJob(id, userId)).rejects.toThrow('No storefront deploy')
    await svc.confirmImportWindow(id)
    await svc.startImportJob(id, userId)
    expect(h.emitted.some((e) => e.name === 'ops/import.requested' && e.data.jobId === id)).toBe(
      true
    )
    const quiet = async () => ({ opsApp: 1, total: 5, busy: false })
    expect(
      await stages.runStagePage(id, 'finding_companies', {
        pooler: async () => ({ opsApp: 11, total: 5, busy: true }),
      })
    ).toMatchObject({ kind: 'busy' })
    expect(await stages.runStagePage(id, 'finding_companies', { pooler: quiet })).toEqual({
      kind: 'page',
      finished: false,
    })
    await svc.pauseImportJob(id)
    expect(await stages.runStagePage(id, 'finding_companies', { pooler: quiet })).toEqual({
      kind: 'paused',
    })
    await svc.resumeImportJob(id)
    while ((await stages.nextStage(id)) !== null)
      await stages.runStagePage(id, (await stages.nextStage(id))!, { pooler: quiet })
    await stages.markReadyToReview(id)
    expect(seen).toEqual([0, 1, 2])
    const j = await opsDb.importJob.findUniqueOrThrow({ where: { id } })
    expect(j.status).toBe('reviewing')
    expect(j.counters).toMatchObject({ companiesFound: 3, percent: 100 })
  })

  it('a re-run is an incremental child that inherits the parent’s decisions', async () => {
    const parent = await job()
    const c = await candidate(parent, 21, 'likely')
    await cand.decideCandidate({ id: c, decision: { kind: 'skip' }, userId })
    await opsDb.importJob.update({ where: { id: parent }, data: { status: 'finished' } })
    const child = await svc.rerunImportJob(parent, userId)
    jobs.push(child.id)
    expect(
      await opsDb.importJob.findUniqueOrThrow({
        where: { id: child.id },
        select: { kind: true, parentJobId: true },
      })
    ).toEqual({ kind: 'incremental', parentJobId: parent })
    expect(
      await svc.inheritedDecision(child.id, {
        entity: 'company',
        sourceSystem: 'legacy_admin',
        sourceKey: `public.accounts:${TAG}-21`,
      })
    ).toEqual({ status: 'skipped', targetId: null })
  })

  it('the send gate refuses an email about an untouched imported enquiry, and allows it once a person changed it', async () => {
    const id = await job()
    const enq = await opsDb.enquiry.create({
      data: {
        ref: `ENQ-2098-${String(Date.now()).slice(-7)}`,
        title: TAG,
        receivedVia: 'history_import',
        receivedAt: new Date('2025-06-01T06:00:00Z'),
      },
      select: { id: true },
    })
    await opsDb.$transaction((tx) =>
      prov.recordImported(tx, id, 'legacy_admin', `public.enquiries:${TAG}`, [
        { recordType: 'enquiry', recordId: enq.id },
      ])
    )
    const out = await opsDb.outboundEmail.create({
      data: {
        channel: 'gmail',
        kind: 'follow_up',
        toAddresses: ['buyer@client.example.test'],
        ccAddresses: [],
        bccAddresses: [],
        subject: 'Re',
        bodyText: 'x',
        bodyHtml: '<p>x</p>',
        status: 'draft',
        idempotencyKey: `${TAG}-1`,
        enquiryId: enq.id,
      },
      select: { id: true },
    })
    expect(
      await prov.importedRecordCheck({ outboundId: out.id, kind: 'follow_up', basisHash: null })
    ).toBe('imported_record')
    expect(await prov.isImportedUntouched({ enquiryId: enq.id })).toBe(true)
    await prov.markTouched(opsDb, 'enquiry', enq.id, 'changed by a person')
    expect(
      await prov.importedRecordCheck({ outboundId: out.id, kind: 'follow_up', basisHash: null })
    ).toBeNull()
    void randomUUID
  })
})
