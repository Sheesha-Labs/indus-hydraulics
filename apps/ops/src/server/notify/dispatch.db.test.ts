import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * The dispatcher's steps on the local database (S30-T03): a locked alert in quiet hours goes now; a Brief only
 * event sends nothing; a non-locked push in quiet hours is held to 07:00; the email goes once through the system
 * sender with no amount in it; a bump within 10 minutes does not push again.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
process.env.NEXT_PUBLIC_OPS_BASE_URL ??= 'http://localhost:3150'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('../../inngest/emit-batch', () => ({ emitEvents: async () => 0 }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const { raiseNotification } = await import('./raise')
const d = await import('./dispatch')

describe.skipIf(!DB_URL)('notification dispatch · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  let userId = ''
  const key = (s: string) => `dispatch-${stamp}-${s}`
  const idOf = async (k: string) =>
    (await opsDb.notification.findFirstOrThrow({ where: { dedupeKey: k, userId } })).id
  // Wed 2026-12-09 23:15 Dubai: quiet hours on a working day (2-3 December are UAE National Day).
  const night = new Date('2026-12-09T19:15:00Z')

  beforeAll(async () => {
    userId = (
      await opsDb.user.create({
        data: {
          email: `dispatch-${stamp}@example.test`,
          name: 'Dispatch Test',
          initials: 'DT',
          role: 'helper',
          status: 'active',
        },
        select: { id: true },
      })
    ).id
    await opsDb.notificationPreference.create({
      data: { userId, event: 'supplier_late', channel: 'brief_only', channels: ['brief_only'] },
    })
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t
        .$executeRawUnsafe(
          `DELETE FROM ops.outbound_email WHERE "idempotencyKey" LIKE 'notif-email:%' AND "toAddresses"::text LIKE $1`,
          `%dispatch-${stamp}%`
        )
        .catch(() => undefined)
      await t.$executeRawUnsafe(`DELETE FROM ops.notification WHERE "userId" = $1::uuid`, userId)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.notification_preference WHERE "userId" = $1::uuid`,
        userId
      )
      await t.$executeRawUnsafe(`DELETE FROM ops."user" WHERE id = $1::uuid`, userId)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('sends a locked alert at once, even in quiet hours', async () => {
    await raiseNotification({
      event: 'mailbox_disconnected',
      title: 'Mailbox disconnected',
      dedupeKey: key('locked'),
      audience: [userId],
    })
    expect(await d.planDispatch(await idOf(key('locked')), night)).toMatchObject({
      push: 'now',
      email: 'now',
    })
  })

  it('keeps Brief only out of push and email, and out of the bell', async () => {
    await raiseNotification({
      event: 'supplier_late',
      title: 'Supplier late',
      dedupeKey: key('brief'),
      audience: [userId],
    })
    const id = await idOf(key('brief'))
    expect((await opsDb.notification.findUniqueOrThrow({ where: { id } })).channels).toEqual([
      'brief_only',
    ])
    expect(await d.planDispatch(id, night)).toMatchObject({ push: 'none', email: 'none' })
  })

  it('holds a normal push to the quiet end', async () => {
    await raiseNotification({
      event: 'client_replied',
      title: 'Client replied',
      dedupeKey: key('held'),
      audience: [userId],
    })
    const plan = (await d.planDispatch(await idOf(key('held')), night))!
    expect(plan.push).toBe('2026-12-10T03:00:00.000Z')
    expect(d.holdOf(plan)).toBe('2026-12-10T03:00:00.000Z')
  })

  it('emails once, without the amount', async () => {
    await raiseNotification({
      event: 'po_received',
      title: 'PO received for AED 48,000.00',
      body: 'Check it against the quotation.',
      dedupeKey: key('email'),
      actionUrl: '/review',
      audience: [userId],
    })
    const id = await idOf(key('email'))
    const first = await d.deliverEmail(id)
    expect(['sent', 'suppressed_preview', 'failed']).toContain(first.status)
    const row = await opsDb.outboundEmail.findFirstOrThrow({
      where: { idempotencyKey: `notif-email:${id}` },
      select: { subject: true, kind: true, channel: true },
    })
    expect(row).toMatchObject({ kind: 'notification_email', channel: 'system' })
    expect(row.subject).not.toMatch(/48,000/)
    if (first.status !== 'failed') expect((await d.deliverEmail(id)).status).toBe('already')
  })

  it('does not push a bump again within 10 minutes', async () => {
    await raiseNotification({
      event: 'client_replied',
      title: 'One',
      dedupeKey: key('bump'),
      audience: [userId],
    })
    const id = await idOf(key('bump'))
    await opsDb.notification.update({ where: { id }, data: { pushedAt: new Date() } })
    expect(await d.deliverPush(id)).toEqual({ sent: 0, skipped: 'recent' })
  })
})
