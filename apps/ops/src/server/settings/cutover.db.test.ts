import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * The cutover checklist on the local database (S21-T01, board 237):
 *   - steps move forward only; Done needs evidence; Done is final
 *   - an Owner-only step marked done by the Helper waits for the Owner; the Helper cannot sign it off
 *   - Roll back intake needs a reason, flips the route through ops.set_intake_route and records it
 *   - replay sends every unconsumed outbox row to the consumer again
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const h = vi.hoisted(() => ({ sent: [] as Array<{ name: string; id?: string }> }))
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
  withScope: () => undefined,
}))
vi.mock('../../inngest/emit-batch', () => ({
  emitEvents: async (events: Array<{ name: string; id?: string }>) => {
    h.sent.push(...events)
    return events.length
  },
}))

const {
  setCutoverStepStatus,
  signOffCutoverStep,
  rollbackIntake,
  replayQueuedSubmissions,
  cutoverSubjectId,
} = await import('./cutover')

describe.skipIf(!DB_URL)('cutover checklist · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  let owner = { id: '', role: 'owner', name: 'Owner' }
  let helper = { id: '', role: 'helper', name: 'Helper' }
  let routeBefore = 'admin'

  const reset = () =>
    su.$executeRawUnsafe(
      `UPDATE ops.checklist_item SET status = 'todo', "doneById" = NULL, "doneAt" = NULL, "signedOffById" = NULL, "signedOffAt" = NULL, evidence = NULL, "startedAt" = NULL, detail = NULL WHERE checklist = 'cutover'`
    )

  beforeAll(async () => {
    const o = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    const hp = await opsDb.user.findFirstOrThrow({ where: { role: 'helper', status: 'active' } })
    owner = { id: o.id, role: 'owner', name: o.name }
    helper = { id: hp.id, role: 'helper', name: hp.name }
    const r = await su.$queryRawUnsafe<Array<{ route: string }>>(
      `SELECT "intakeRoute" AS route FROM public.store_settings LIMIT 1`
    )
    routeBefore = r[0]?.route ?? 'admin'
    await reset()
  })

  afterAll(async () => {
    await reset()
    await su.$executeRawUnsafe(`UPDATE public.store_settings SET "intakeRoute" = $1`, routeBefore)
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      for (const k of ['coverage', 'numbering', 'intake_switch'] as const)
        await t.$executeRawUnsafe(
          `DELETE FROM ops.activity_event WHERE "subjectId" = $1::uuid`,
          cutoverSubjectId(k)
        )
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('moves a step forward only, and Done needs evidence', async () => {
    await expect(setCutoverStepStatus(helper, { key: 'coverage', status: 'done' })).rejects.toThrow(
      /note or a link/
    )
    expect(await setCutoverStepStatus(helper, { key: 'coverage', status: 'in_progress' })).toEqual({
      status: 'in_progress',
      awaitingSignoff: false,
    })
    await setCutoverStepStatus(helper, {
      key: 'coverage',
      status: 'done',
      evidence: { note: 'Enquiry to quotation covered since S17' },
    })
    await expect(
      setCutoverStepStatus(owner, { key: 'coverage', status: 'in_progress' })
    ).rejects.toThrow(/cannot go back/)
    const row = await opsDb.checklistItem.findFirstOrThrow({
      where: { checklist: 'cutover', key: 'coverage' },
    })
    expect(row.status).toBe('done')
    expect(row.doneById).toBe(helper.id)
    expect(row.startedAt).not.toBeNull()
    expect(row.evidence).toEqual({ note: 'Enquiry to quotation covered since S17' })
    const events = await opsDb.activityEvent.count({
      where: { subjectId: cutoverSubjectId('coverage') },
    })
    expect(events).toBe(2)
  })

  it('lets only the Owner sign off an Owner-only step', async () => {
    const r = await setCutoverStepStatus(helper, {
      key: 'numbering',
      status: 'done',
      evidence: { note: 'Seed record INDUS/Q next confirmed' },
    })
    expect(r.awaitingSignoff).toBe(true)
    await expect(signOffCutoverStep(helper, { key: 'numbering' })).rejects.toThrow(/Only the Owner/)
    await expect(signOffCutoverStep(owner, { key: 'coverage' })).rejects.toThrow(/no sign-off/)
    await signOffCutoverStep(owner, { key: 'numbering' })
    const row = await opsDb.checklistItem.findFirstOrThrow({
      where: { checklist: 'cutover', key: 'numbering' },
    })
    expect(row.signedOffById).toBe(owner.id)
    await expect(signOffCutoverStep(owner, { key: 'numbering' })).rejects.toThrow(/already/)
  })

  it('rolls intake back through the database function, with a reason', async () => {
    await su.$executeRawUnsafe(`UPDATE public.store_settings SET "intakeRoute" = 'both'`)
    await expect(rollbackIntake(helper, { reason: 'no' })).rejects.toThrow(/reason/)
    expect(await rollbackIntake(helper, { reason: 'Forms not reaching Operations' })).toEqual({
      previous: 'both',
    })
    const r = await su.$queryRawUnsafe<Array<{ route: string }>>(
      `SELECT "intakeRoute" AS route FROM public.store_settings LIMIT 1`
    )
    expect(r[0]?.route).toBe('admin')
    const row = await opsDb.checklistItem.findFirstOrThrow({
      where: { checklist: 'cutover', key: 'intake_switch' },
    })
    expect(row.status).toBe('rolled_back')
    expect((row.detail as { reason: string }).reason).toBe('Forms not reaching Operations')
    const ev = await opsDb.activityEvent.findFirst({
      where: { subjectId: cutoverSubjectId('intake_switch'), field: 'intake.route' },
    })
    expect(ev?.after).toBe('admin')
    await expect(rollbackIntake(helper, { reason: 'Again, already admin' })).rejects.toThrow(
      /already goes/
    )
    // ops_app cannot write public.store_settings directly; the function is the only way.
    await expect(
      opsDb.$executeRawUnsafe(`UPDATE public.store_settings SET "intakeRoute" = 'ops'`)
    ).rejects.toThrow()
    await expect(
      opsDb.$queryRawUnsafe(`SELECT ops.set_intake_route('nowhere', 'a valid reason')`)
    ).rejects.toThrow(/admin, both or ops/)
    // A rolled-back step starts again from In progress.
    await setCutoverStepStatus(helper, { key: 'intake_switch', status: 'in_progress' })
  })

  it('replays every unconsumed outbox row', async () => {
    const before = await opsDb.$queryRawUnsafe<Array<{ n: bigint }>>(
      `SELECT count(*) AS n FROM ops.intake_event_inbox WHERE "consumedAt" IS NULL`
    )
    const n = await replayQueuedSubmissions()
    expect(n).toBe(Math.min(500, Number(before[0]?.n ?? 0)))
    expect(h.sent.every((e) => /^intake:.+:replay:\d+$/.test(e.id ?? ''))).toBe(true)
  })
})
