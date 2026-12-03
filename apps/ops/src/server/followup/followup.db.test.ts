import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Follow-up on the local database (S22-T01):
 *   - a sent Operations quotation is planned on a cadence; an imported one, or one on a won enquiry, is not
 *   - #21 creates one task for the touch and sets the next touch; asking again returns the same action and task
 *   - #22 without the quotation's email is Unsure (nothing to reply to); the validity guard refuses at approval
 *   - pausing cancels open follow-up cards and moves the plan past the pause
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async () => undefined,
  emitEvent: async () => true,
}))

const { followUpPlans, dueToday } = await import('./schedule')
const { pauseFollowUpReminders } = await import('./pause')
const { runActionForTest } = await import('../assistant/testing/run-action')
const email = (await import('../assistant/actions/follow-up-email')).default

const SENT = new Date('2026-09-01T06:00:00Z')

describe.skipIf(!DB_URL)('follow-up · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = Date.now().toString().slice(-6)
  const made: string[] = []
  let enquiryId = ''
  let liveId = ''
  let importedId = ''
  let owner = ''

  const quotation = (n: string, origin: 'ops' | 'history_import') =>
    opsDb.quotation.create({
      data: {
        enquiryId,
        number: `INDUS/Q8${stamp}${n}`,
        currency: 'AED',
        vatTreatment: 'local_standard',
        status: 'sent',
        sentAt: SENT,
        origin,
      },
      select: { id: true },
    })

  beforeAll(async () => {
    owner = (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id
    const e = await opsDb.enquiry.findFirstOrThrow({
      where: {
        clientId: { not: null },
        stage: { in: ['quoted', 'negotiation', 'pricing', 'sourcing'] },
        isTender: false,
      },
      select: { id: true },
    })
    enquiryId = e.id
    liveId = (await quotation('1', 'ops')).id
    importedId = (await quotation('2', 'history_import')).id
    made.push(liveId, importedId)
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.task WHERE "subjectId" = ANY($1::uuid[])`, made)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "subjectId" = ANY($1::uuid[])`,
        made
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.assistant_action WHERE "subjectId" = ANY($1::uuid[])`,
        made
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.quotation WHERE id = ANY($1::uuid[])`, made)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('plans Operations quotations only', async () => {
    const plans = await followUpPlans(new Date(), [liveId, importedId])
    expect(plans.map((p) => p.quotationId)).toEqual([liveId])
    expect(['New client', 'Active']).toContain(plans[0]!.cadence)
    const due = dueToday(plans)
    expect(due.length).toBeGreaterThan(0)
    expect(due.every((d) => d.touch.due <= new Date().toISOString().slice(0, 10))).toBe(true)
  })

  it('#21 makes one task for the touch, and asking again returns the same action', async () => {
    const [plan] = await followUpPlans(new Date(), [liveId])
    const t = plan!.touches.find((x) => x.kind === 'reminder_to_user')!
    const request = {
      actionKey: 'follow_up_reminders',
      subjectType: 'quotation' as const,
      subjectId: liveId,
      enquiryId,
      trigger: 'cron',
      origin: 'live' as const,
      sourceVersion: `${t.anchor}:${t.step}`,
    }
    const first = await runActionForTest(request)
    const again = await runActionForTest(request)
    expect(again.actionId).toBe(first.actionId)
    const tasks = await opsDb.task.findMany({ where: { subjectId: liveId, kind: 'follow_up' } })
    if (first.state === 'done' || first.state === 'running') {
      expect(tasks).toHaveLength(1)
      expect(tasks[0]!.title).toMatch(/^Follow up ENQ-/)
      const q = await opsDb.quotation.findUniqueOrThrow({
        where: { id: liveId },
        select: { nextTouchAt: true },
      })
      expect(q.nextTouchAt?.toISOString().slice(0, 10)).toBe(t.due)
    } else {
      // A level below Do and tell proposes the reminder instead: still one action, no task yet.
      expect(first.state).toBe('proposed')
      expect(tasks).toHaveLength(0)
    }
  })

  it('#22 without the quotation’s email is Unsure, and approval refuses a validity chase', async () => {
    const [plan] = await followUpPlans(new Date(), [liveId])
    const t = plan!.touches.find((x) => x.kind === 'email_to_client') ?? plan!.touches[0]!
    const r = await runActionForTest({
      actionKey: 'follow_up_emails',
      subjectType: 'quotation',
      subjectId: liveId,
      enquiryId,
      trigger: 'cron',
      origin: 'live',
      sourceVersion: `${t.anchor}:${t.step}`,
    })
    const row = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: r.actionId },
      select: { confidence: true },
    })
    expect(row.confidence).toBe('unsure')
    const reason = await email.approvalCheck!(
      {
        subject: 'Re: quotation',
        body: 'Dear Omar,\n\nOur quotation is valid until Friday, so please confirm.',
      },
      {
        actionKey: 'follow_up_emails',
        subjectType: 'quotation',
        subjectId: liveId,
        enquiryId,
        trigger: 'person',
        origin: 'live',
        sourceVersion: 'x',
      }
    )
    expect(reason).toMatch(/never mentions the quotation’s validity/)
  })

  it('pausing cancels open follow-up cards and moves the plan past the pause', async () => {
    const until = new Date(Date.UTC(2031, 0, 15))
    const out = await opsDb.$transaction((tx) =>
      pauseFollowUpReminders(tx, { quotationId: liveId, until, actor: { id: owner } })
    )
    expect(out.cancelled).toBeGreaterThanOrEqual(0)
    const open = await opsDb.assistantAction.count({
      where: { subjectId: liveId, state: { in: ['proposed', 'later'] } },
    })
    expect(open).toBe(0)
    const [plan] = await followUpPlans(new Date(), [liveId])
    expect(plan!.touches.every((x) => x.due >= '2031-01-15')).toBe(true)
    expect(dueToday([plan!])).toEqual([])
    await opsDb.quotation.update({
      where: { id: liveId },
      data: { remindersPausedUntil: null, marginPct: new Prisma.Decimal(0) },
    })
  })
})
