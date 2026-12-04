import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildQueueWorld,
  CLIENT,
  cleanQueue,
  localDatabaseUrl,
  memoryStorage,
  storedFile,
  type QueueWorld,
} from './testing/fixture'

/**
 * S36-T03 (board 222) on the local database: a message over Gmail's 25 MB stops at the gate as too large before
 * any Google call; a person's retry is always a new outbound row with a new key, the next attempt number and a
 * fresh undo window, and a double click finds the same row. Skips without a local DB.
 */
const DB_URL = localDatabaseUrl()

vi.mock('@sentry/nextjs', () => ({
  withScope: (fn: (scope: { setTag: () => void }) => void) => fn({ setTag: () => undefined }),
  captureException: () => undefined,
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))

const TAG = 'fail36'
const PROD = { APP_ENV: 'production' as const, OPS_SEND_ALLOWLIST: undefined }

describe.skipIf(!DB_URL)('send failures · local database', () => {
  process.env.APP_ENV = 'test'
  let db: typeof import('@indus/ops-db').opsDb
  let schedule: typeof import('./schedule')
  let gate: typeof import('./gate')
  let retry: typeof import('./retry')
  let storage: typeof import('../storage/storage')
  let world: QueueWorld
  const objects = new Map<string, Uint8Array>()
  let seq = 0
  const emit = async () => undefined

  async function queue(extra: Partial<import('./schedule').ScheduleInput> = {}) {
    seq += 1
    return schedule.scheduleSend(
      {
        idempotencyKey: `s04q:${TAG}:${Date.now()}:${seq}`,
        kind: 'follow_up',
        mailboxId: world.salesId,
        to: [CLIENT],
        subject: 'Your enquiry',
        bodyHtml: '<p>Thank you.</p>',
        createdById: world.ownerId,
        ...extra,
      },
      { emit, now: () => new Date(Date.now() - 10 * 60_000) }
    )
  }

  beforeAll(async () => {
    ;({ opsDb: db } = await import('@indus/ops-db'))
    schedule = await import('./schedule')
    gate = await import('./gate')
    retry = await import('./retry')
    storage = await import('../storage/storage')
    storage.setStorageForTests(memoryStorage(objects))
  })

  beforeEach(async () => {
    objects.clear()
    world = await buildQueueWorld(db, TAG)
  })

  afterAll(async () => {
    storage.setStorageForTests(null)
    await cleanQueue(db, TAG)
    await db.$disconnect()
  })

  it('over 25 MB stops at the gate as too large, with the biggest files, before Google', async () => {
    const fileId = await storedFile(db, objects, TAG, 'datasheets.pdf')
    await db.storedFile.update({ where: { id: fileId }, data: { sizeBytes: 31 * 1024 * 1024 } })
    const r = await queue({ attachments: [{ fileId, filename: 'datasheets.pdf' }] })
    const g = await gate.sendGate(r.outboundId, { env: PROD, isPaused: async () => false })
    expect(g).toMatchObject({ kind: 'stop', reason: 'too_large' })
    const row = await db.outboundEmail.findUniqueOrThrow({ where: { id: r.outboundId } })
    expect(row.status).toBe('failed')
    expect(row.failureKind).toBe('too_large')
    expect(row.failureDetail).toMatchObject({
      limitBytes: 26_214_400,
      largestAttachments: [{ name: 'datasheets.pdf' }],
    })
  })

  it('a retry is a new row: new key, next attempt, fresh undo; the original records the decision', async () => {
    const r = await queue()
    await db.outboundEmail.update({
      where: { id: r.outboundId },
      data: { status: 'failed', failureKind: 'not_dispatched' },
    })
    const original = await db.outboundEmail.findUniqueOrThrow({ where: { id: r.outboundId } })
    const again = await retry.retryOutbound(r.outboundId, { id: world.ownerId }, {}, { emit })
    expect(again.duplicate).toBe(false)
    expect(again.outboundId).not.toBe(r.outboundId)
    const row = await db.outboundEmail.findUniqueOrThrow({ where: { id: again.outboundId } })
    expect(row).toMatchObject({
      idempotencyKey: `${original.idempotencyKey}:r2`,
      attemptNo: 2,
      retryOfId: r.outboundId,
      status: 'scheduled',
    })
    expect(row.undoUntil!.getTime()).toBeGreaterThan(Date.now())
    const before = await db.outboundEmail.findUniqueOrThrow({ where: { id: r.outboundId } })
    expect(before).toMatchObject({
      status: 'failed',
      decision: 'resent',
      decisionById: world.ownerId,
    })

    const twice = await retry.retryOutbound(r.outboundId, { id: world.ownerId }, {}, { emit })
    expect(twice).toMatchObject({ outboundId: again.outboundId, duplicate: true })
  })

  it('refuses to retry a send that has not failed', async () => {
    const r = await queue()
    await expect(
      retry.retryOutbound(r.outboundId, { id: world.ownerId }, {}, { emit })
    ).rejects.toThrow('Only a failed, unknown or bounced send can be retried.')
  })
})
