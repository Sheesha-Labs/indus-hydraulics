import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Switching intake to Operations on the local database (S21-T04):
 *   - refused from the old admin, and while sign-offs are awaited, listing what is missing
 *   - a clean dark run switches: route ops, step 4 In progress, one activity row
 *   - the live test waits until a TEST INTAKE submission arrives
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
process.env.RESEND_OPS_API_KEY ??= 're_test_local'
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
}))
vi.mock('../../inngest/emit-batch', () => ({ emitEvents: async (e: unknown[]) => e.length }))

const { intakeSwitchFacts, switchIntake, verifyLiveTest } = await import('./switch')
const { cutoverSubjectId } = await import('../settings/cutover')

describe.skipIf(!DB_URL)('intake switch · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  let helper = { id: '', role: 'helper', name: 'Helper' }
  let routeBefore = 'admin'
  let awaitingTemplates: string[] = []
  let awaitingSettings: string[] = []
  let consumedIds: string[] = []

  beforeAll(async () => {
    const h = await opsDb.user.findFirstOrThrow({ where: { role: 'helper', status: 'active' } })
    helper = { id: h.id, role: 'helper', name: h.name }
    const r = await su.$queryRawUnsafe<Array<{ route: string }>>(
      `SELECT "intakeRoute" AS route FROM public.store_settings LIMIT 1`
    )
    routeBefore = r[0]?.route ?? 'admin'
    awaitingTemplates = (
      await su.$queryRawUnsafe<Array<{ key: string }>>(
        `SELECT key FROM ops.email_template WHERE key LIKE 'visitor_%' AND "signoffStatus" = 'awaiting'`
      )
    ).map((x) => x.key)
    awaitingSettings = (
      await su.$queryRawUnsafe<Array<{ key: string }>>(
        `SELECT key FROM ops.settings_entry WHERE key IN ('intake','intake.callback','intake.alerts','intake.visitor','visitor.sender') AND "signoffStatus" = 'awaiting'`
      )
    ).map((x) => x.key)
    await su.$executeRawUnsafe(
      `UPDATE ops.checklist_item SET status = 'todo', "startedAt" = NULL, "doneById" = NULL, "doneAt" = NULL, detail = NULL, evidence = NULL WHERE checklist = 'cutover' AND key = 'intake_switch'`
    )
  })

  afterAll(async () => {
    await su.$executeRawUnsafe(`UPDATE public.store_settings SET "intakeRoute" = $1`, routeBefore)
    if (awaitingTemplates.length)
      await su.$executeRawUnsafe(
        `UPDATE ops.email_template SET "signoffStatus" = 'awaiting', "signedOffById" = NULL, "signedOffAt" = NULL WHERE key = ANY($1::text[])`,
        awaitingTemplates
      )
    if (awaitingSettings.length)
      await su.$executeRawUnsafe(
        `UPDATE ops.settings_entry SET "signoffStatus" = 'awaiting', "signedOffById" = NULL, "signedOffAt" = NULL WHERE key = ANY($1::text[])`,
        awaitingSettings
      )
    if (consumedIds.length)
      await su.$executeRawUnsafe(
        `UPDATE public.ops_intake_event SET "consumedAt" = NULL WHERE id::text = ANY($1::text[])`,
        consumedIds
      )
    await su.$executeRawUnsafe(
      `UPDATE ops.checklist_item SET status = 'todo', "startedAt" = NULL WHERE checklist = 'cutover' AND key = 'intake_switch'`
    )
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "subjectId" = $1::uuid`,
        cutoverSubjectId('intake_switch')
      )
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('is refused from the old admin and while sign-offs are awaited', async () => {
    await su.$executeRawUnsafe(`UPDATE public.store_settings SET "intakeRoute" = 'admin'`)
    await expect(switchIntake(helper, { to: 'ops' })).rejects.toThrow(/dark run \(route both\)/)
    await su.$executeRawUnsafe(`UPDATE public.store_settings SET "intakeRoute" = 'both'`)
    await su.$executeRawUnsafe(
      `UPDATE ops.email_template SET "signoffStatus" = 'awaiting', "signedOffById" = NULL, "signedOffAt" = NULL WHERE key = 'visitor_rfq_received'`
    )
    if (!awaitingTemplates.includes('visitor_rfq_received'))
      awaitingTemplates = [...awaitingTemplates, 'visitor_rfq_received']
    await expect(switchIntake(helper, { to: 'ops' })).rejects.toThrow(
      /Waiting for the Owner’s sign-off/
    )
  })

  it('switches a clean dark run to Operations', async () => {
    const owner = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    await su.$executeRawUnsafe(
      `UPDATE ops.email_template SET "signoffStatus" = 'signed_off', "signedOffById" = $1::uuid, "signedOffAt" = now() WHERE key LIKE 'visitor_%'`,
      owner
    )
    await su.$executeRawUnsafe(
      `UPDATE ops.settings_entry SET "signoffStatus" = 'signed_off', "signedOffById" = $1::uuid, "signedOffAt" = now() WHERE key IN ('intake','intake.callback','intake.alerts','intake.visitor','visitor.sender')`,
      owner
    )
    // Old leftovers in the local outbox would block the switch; mark them consumed for the test and put them back.
    consumedIds = (
      await su.$queryRawUnsafe<Array<{ id: string }>>(
        `UPDATE public.ops_intake_event SET "consumedAt" = now() WHERE "consumedAt" IS NULL RETURNING id::text AS id`
      )
    ).map((x) => x.id)
    await su.$executeRawUnsafe(
      `UPDATE ops.notification SET "createdAt" = now() - interval '2 days' WHERE event = 'intake_not_reaching' AND "createdAt" > now() - interval '1 day'`
    )
    await su.$executeRawUnsafe(`UPDATE ops.intake_monitor SET health = 'live', since = NULL`)
    const facts = await intakeSwitchFacts()
    expect(facts).toMatchObject({
      route: 'both',
      staleUnconsumed: 0,
      healthyFor24h: true,
      awaitingSignoff: [],
    })
    expect(await switchIntake(helper, { to: 'ops' })).toEqual({ previous: 'both', replayed: 0 })
    const r = await su.$queryRawUnsafe<Array<{ route: string }>>(
      `SELECT "intakeRoute" AS route FROM public.store_settings LIMIT 1`
    )
    expect(r[0]?.route).toBe('ops')
    const step = await opsDb.checklistItem.findFirstOrThrow({
      where: { checklist: 'cutover', key: 'intake_switch' },
    })
    expect(step.status).toBe('in_progress')
    expect(
      await opsDb.activityEvent.count({
        where: { subjectId: cutoverSubjectId('intake_switch'), field: 'intake.route' },
      })
    ).toBe(1)
    await expect(switchIntake(helper, { to: 'ops' })).rejects.toThrow(/already goes to Operations/)
  })

  it('waits for the TEST INTAKE submission', async () => {
    const out = await verifyLiveTest(helper, { since: new Date(Date.now() + 60_000).toISOString() })
    expect(out.state).toBe('waiting')
  })
})
