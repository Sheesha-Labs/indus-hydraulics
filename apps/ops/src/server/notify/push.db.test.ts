import webpush from 'web-push'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Web Push on the local database (S30-T02): a subscription's keys are stored sealed; a 201 marks it used, a 410
 * retires it, a 500 counts a failure; the payload never carries an amount or an account number, and only a
 * console path; revoking the session that subscribed revokes the subscription.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const vapid = webpush.generateVAPIDKeys()
process.env.OPS_TOKEN_KEYS ??= JSON.stringify({ t1: Buffer.alloc(32, 4).toString('base64') })
process.env.OPS_TOKEN_KEY_ACTIVE ??= 't1'
process.env.VAPID_PUBLIC_KEY = vapid.publicKey
process.env.VAPID_PRIVATE_KEY = vapid.privateKey
process.env.VAPID_SUBJECT = 'mailto:ops@example.test'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))

const push = await import('./push')
const { revokeSession } = await import('../access/sessions')

describe.skipIf(!DB_URL)('web push · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { user: '', session: '', sub: '' }
  const endpoint = `https://push.example.test/send/${stamp}`

  beforeAll(async () => {
    ids.user = (
      await opsDb.user.create({
        data: {
          email: `push-${stamp}@example.test`,
          name: 'Push Test',
          initials: 'PT',
          role: 'helper',
          status: 'active',
        },
        select: { id: true },
      })
    ).id
    ids.session = (
      await opsDb.userSession.create({
        data: {
          sessionToken: `push-${stamp}`,
          userId: ids.user,
          method: 'google',
          expires: new Date(Date.now() + 86_400_000),
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.push_subscription WHERE "userId" = $1::uuid`,
        ids.user
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.auth_event WHERE "userId" = $1::uuid`, ids.user)
      await t.$executeRawUnsafe(`DELETE FROM ops.user_session WHERE "userId" = $1::uuid`, ids.user)
      await t.$executeRawUnsafe(`DELETE FROM ops."user" WHERE id = $1::uuid`, ids.user)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  const p256dh = 'B' + 'x'.repeat(86)
  const auth = 'a'.repeat(22)

  it('stores the keys sealed', async () => {
    ids.sub = (
      await push.saveSubscription({
        userId: ids.user,
        sessionId: ids.session,
        subscription: { endpoint, keys: { p256dh, auth } },
        label: 'iPhone · Safari',
        userAgent: 'test',
      })
    ).id
    const row = await opsDb.pushSubscription.findUniqueOrThrow({ where: { id: ids.sub } })
    expect(row.p256dh).not.toBe(p256dh)
    expect(row.auth).toMatch(/^v1\./)
  })

  it('marks a delivered push used, retires a gone one and counts a failure', async () => {
    let seen: { body: string; options: webpush.RequestOptions; keys: unknown } | null = null
    const ok = vi.fn(
      async (sub: { keys: unknown }, body: string, options: webpush.RequestOptions) => {
        seen = { body, options, keys: sub.keys }
        return { statusCode: 201 }
      }
    )
    expect(
      await push.sendPush(
        ids.sub,
        {
          title: 'Payment of AED 12,500.00 received',
          body: 'Into AE070331234567890123456 today',
          url: 'https://elsewhere.example/x',
          tag: 'payment:1',
        },
        { urgent: true, send: ok }
      )
    ).toBe('sent')
    expect(seen!.keys).toEqual({ p256dh, auth })
    expect(seen!.options.urgency).toBe('high')
    expect(JSON.parse(seen!.body)).toEqual({
      title: 'Indus Operations',
      body: 'Open Indus Operations for the details.',
      url: '/today',
      tag: 'payment:1',
    })
    const used = await opsDb.pushSubscription.findUniqueOrThrow({ where: { id: ids.sub } })
    expect(used.lastUsedAt).not.toBeNull()

    const boom = vi.fn(async () => {
      throw Object.assign(new Error('server'), { statusCode: 500 })
    })
    expect(
      await push.sendPush(
        ids.sub,
        { title: 'x', body: 'y', url: '/review', tag: 't' },
        { send: boom }
      )
    ).toBe('failed')
    expect(
      (await opsDb.pushSubscription.findUniqueOrThrow({ where: { id: ids.sub } })).failedCount
    ).toBe(1)

    const gone = vi.fn(async () => {
      throw Object.assign(new Error('gone'), { statusCode: 410 })
    })
    expect(
      await push.sendPush(
        ids.sub,
        { title: 'x', body: 'y', url: '/review', tag: 't' },
        { send: gone }
      )
    ).toBe('gone')
    expect(
      (await opsDb.pushSubscription.findUniqueOrThrow({ where: { id: ids.sub } })).revokedAt
    ).not.toBeNull()
  })

  it('revokes a subscription with the session that made it', async () => {
    await push.saveSubscription({
      userId: ids.user,
      sessionId: ids.session,
      subscription: { endpoint, keys: { p256dh, auth } },
      label: 'Mac · Chrome',
      userAgent: null,
    })
    expect(
      (await opsDb.pushSubscription.findUniqueOrThrow({ where: { endpoint } })).revokedAt
    ).toBeNull()
    await revokeSession(opsDb, {
      sessionId: ids.session,
      actor: { id: ids.user, role: 'helper' },
    })
    expect(
      (await opsDb.pushSubscription.findUniqueOrThrow({ where: { endpoint } })).revokedAt
    ).not.toBeNull()
  })
})
