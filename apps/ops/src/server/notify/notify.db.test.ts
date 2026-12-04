import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 180 on the local database (S30-T01): a repeat with new words bumps the open notification, the same words
 * change nothing, a resolved one can recur; resolving closes every user's row; the Assistant's finished work lands
 * in Done for you; the sweep closes a notification whose PO check was decided without a resolve call; the feed's
 * tabs, groups, counts and Mark all read; Dismiss is the person's own.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))

const { raiseNotification } = await import('./raise')
const { resolveByKey, sweepResolved, dismissNotification } = await import('./resolve')
const { notifyKey } = await import('./resolvers')
const { notificationFeed, markAllRead, unreadCount } = await import('./feed')

describe.skipIf(!DB_URL)('notification centre · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { a: '', b: '', enquiry: '', check: '' }
  const key = (s: string) => `test-${stamp}-${s}`

  beforeAll(async () => {
    const mk = async (n: string) =>
      (
        await opsDb.user.create({
          data: {
            email: `notify-${n}-${stamp}@example.test`,
            name: `Notify ${n}`,
            initials: 'N' + n.toUpperCase(),
            role: 'helper',
            status: 'active',
          },
          select: { id: true },
        })
      ).id
    ids.a = await mk('a')
    ids.b = await mk('b')
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2091-${stamp}`,
          title: 'Notification fixture',
          clientId: client.id,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'quoted',
        },
        select: { id: true },
      })
    ).id
    ids.check = (
      await opsDb.poCheck.create({ data: { enquiryId: ids.enquiry }, select: { id: true } })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.notification WHERE "userId" = ANY($1::uuid[])`, [
        ids.a,
        ids.b,
      ])
      await t.$executeRawUnsafe(`DELETE FROM ops.po_check WHERE id = $1::uuid`, ids.check)
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(`DELETE FROM ops."user" WHERE id = ANY($1::uuid[])`, [ids.a, ids.b])
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  const rowsOf = (dedupeKey: string) =>
    opsDb.notification.findMany({ where: { dedupeKey }, orderBy: { createdAt: 'asc' } })

  it('bumps an open notification on new words, ignores the same words, and lets a resolved one recur', async () => {
    const audience = [ids.a, ids.b]
    const k = key('bump')
    expect(
      await raiseNotification({ event: 'other', title: 'One', dedupeKey: k, audience })
    ).toEqual({ created: 2, bumped: 0 })
    await opsDb.notification.updateMany({ where: { dedupeKey: k }, data: { readAt: new Date() } })
    expect(
      await raiseNotification({ event: 'other', title: 'One', dedupeKey: k, audience })
    ).toEqual({ created: 0, bumped: 0 })
    expect((await rowsOf(k)).every((r) => r.readAt !== null)).toBe(true)
    expect(
      await raiseNotification({ event: 'other', title: 'Two', dedupeKey: k, audience })
    ).toEqual({ created: 0, bumped: 2 })
    const bumped = await rowsOf(k)
    expect(bumped.map((r) => [r.title, r.readAt])).toEqual([
      ['Two', null],
      ['Two', null],
    ])
    expect(await resolveByKey(k, 'test')).toBe(2)
    expect((await rowsOf(k)).every((r) => r.resolvedReason === 'test')).toBe(true)
    expect(
      (await raiseNotification({ event: 'other', title: 'Again', dedupeKey: k, audience })).created
    ).toBe(2)
  })

  it('files what the Assistant finished under Done for you, never on the bell', async () => {
    const before = await unreadCount(ids.a)
    await raiseNotification({
      event: 'quote_captured',
      title: 'Quote captured and confirmed',
      dedupeKey: key('done'),
      audience: [ids.a],
      doneByAssistant: true,
    })
    expect(await unreadCount(ids.a)).toBe(before)
    const feed = await notificationFeed(ids.a, { tab: 'done_for_you' })
    expect(feed.rows.map((r) => r.title)).toContain('Quote captured and confirmed')
    expect(feed.rows[0]).toMatchObject({ tone: 'ok', resolved: true })
  })

  it('sweeps a notification whose PO check was decided without a resolve call', async () => {
    const k = notifyKey('po_received', ids.check)
    await raiseNotification({
      event: 'po_received',
      title: 'PO received',
      dedupeKey: k,
      audience: [ids.a, ids.b],
    })
    const old = new Date(Date.now() - 40 * 60_000)
    await opsDb.notification.updateMany({ where: { dedupeKey: k }, data: { createdAt: old } })
    await sweepResolved()
    expect((await rowsOf(k)).every((r) => r.resolvedAt === null)).toBe(true)
    await opsDb.poCheck.update({ where: { id: ids.check }, data: { status: 'order_created' } })
    await sweepResolved()
    expect((await rowsOf(k)).map((r) => r.resolvedReason)).toEqual(['sweep', 'sweep'])
  })

  it('serves tabs, groups and counts, and marks all read', async () => {
    const now = new Date()
    await raiseNotification({
      event: 'callback_overdue',
      severity: 'critical',
      title: 'Call back overdue',
      dedupeKey: key('feed-open'),
      actionUrl: '/callbacks',
      audience: [ids.b],
    })
    await raiseNotification({
      event: 'other',
      title: 'Older note',
      dedupeKey: key('feed-old'),
      audience: [ids.b],
    })
    await opsDb.notification.updateMany({
      where: { dedupeKey: key('feed-old') },
      data: { createdAt: new Date(now.getTime() - 3 * 86_400_000) },
    })
    const all = await notificationFeed(ids.b, { tab: 'all' }, now)
    const call = all.rows.find((r) => r.title === 'Call back overdue')!
    expect(call).toMatchObject({
      tone: 'bad',
      action: 'Call',
      group: 'now',
      unread: true,
      href: '/callbacks',
    })
    expect(all.rows.find((r) => r.title === 'Older note')?.group).toBe('earlier')
    const needs = await notificationFeed(ids.b, { tab: 'needs_you' }, now)
    expect(needs.rows.every((r) => !r.resolved)).toBe(true)
    expect(needs.counts.needs_you).toBe(needs.rows.length)
    const page = await notificationFeed(ids.b, { tab: 'all', limit: 1 }, now)
    expect(page.nextCursor).not.toBeNull()
    const next = await notificationFeed(
      ids.b,
      { tab: 'all', limit: 1, cursor: page.nextCursor },
      now
    )
    expect(next.rows[0]!.id).not.toBe(page.rows[0]!.id)
    expect(all.unread).toBeGreaterThan(0)
    await markAllRead(ids.b)
    expect(await unreadCount(ids.b)).toBe(0)
  })

  it('lets a person dismiss their own row only', async () => {
    const k = key('dismiss')
    await raiseNotification({
      event: 'other',
      title: 'Dismiss me',
      dedupeKey: k,
      audience: [ids.a, ids.b],
    })
    const [ra, rb] = await rowsOf(k)
    const mine = ra!.userId === ids.a ? ra! : rb!
    expect(await dismissNotification(ids.b, mine.id)).toBe(false)
    expect(await dismissNotification(ids.a, mine.id)).toBe(true)
    const after = await rowsOf(k)
    expect(after.find((r) => r.userId === ids.a)?.resolvedReason).toBe('dismissed')
    expect(after.find((r) => r.userId === ids.b)?.resolvedAt).toBeNull()
  })
})
