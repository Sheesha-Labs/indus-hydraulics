import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  buildQueueWorld,
  CLIENT,
  cleanQueue,
  localDatabaseUrl,
  type QueueWorld,
} from './testing/fixture'

/**
 * The first-day walkthrough (S35-T01) runs a real enquiry through the real pipeline, but nothing it drafts may
 * leave the building: the send gate stops every outbound row whose enquiry is a dry run, before the Gmail call.
 * Skips without a local DB.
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

const TAG = 'dryrun'
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const PROD = { APP_ENV: 'production' as const, OPS_SEND_ALLOWLIST: undefined }

describe.skipIf(!DB_URL)('send gate · dry-run enquiries', () => {
  process.env.APP_ENV = 'test'
  let db: typeof import('@indus/ops-db').opsDb
  let schedule: typeof import('./schedule')
  let gate: typeof import('./gate')
  let world: QueueWorld
  const enquiryIds: string[] = []
  let seq = 0

  async function enquiry(isDryRun: boolean) {
    seq += 1
    const e = await db.enquiry.create({
      data: {
        ref: `ENQ-2099-${String(Date.now()).slice(-5)}${seq}`,
        title: 'Walkthrough enquiry',
        receivedVia: 'email',
        receivedAt: new Date(),
        isDryRun,
      },
    })
    enquiryIds.push(e.id)
    return e.id
  }

  async function queue(enquiryId: string) {
    seq += 1
    return schedule.scheduleSend(
      {
        idempotencyKey: `s04q:${TAG}:${Date.now()}:${seq}`,
        kind: 'follow_up',
        mailboxId: world.salesId,
        to: [CLIENT],
        subject: 'Your enquiry',
        bodyHtml: '<p>Thank you for your enquiry.</p>',
        createdById: world.ownerId,
        enquiryId,
      },
      { emit: async () => undefined, now: () => new Date(Date.now() - 10 * 60_000) }
    )
  }

  beforeAll(async () => {
    ;({ opsDb: db } = await import('@indus/ops-db'))
    schedule = await import('./schedule')
    gate = await import('./gate')
    world = await buildQueueWorld(db, TAG)
  })

  afterAll(async () => {
    await cleanQueue(db, TAG)
    const { PrismaClient } = await import('@indus/ops-db')
    const su = new PrismaClient({ datasourceUrl: SUPER })
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      for (const id of enquiryIds) {
        await t.$executeRawUnsafe(`DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`, id)
        await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, id)
      }
    })
    await su.$disconnect()
    await db.$disconnect()
  })

  it('stops a dry-run enquiry’s email as suppressed_dry_run, before any send', async () => {
    const r = await queue(await enquiry(true))
    const g = await gate.sendGate(r.outboundId, { env: PROD, isPaused: async () => false })
    expect(g).toMatchObject({ kind: 'stop', reason: 'dry_run' })
    const row = await db.outboundEmail.findUniqueOrThrow({ where: { id: r.outboundId } })
    expect(row.status).toBe('suppressed_dry_run')
    expect(row.sentAt).toBeNull()
  })

  it('lets a real enquiry’s email through the dry-run check', async () => {
    const r = await queue(await enquiry(false))
    const g = await gate.sendGate(r.outboundId, { env: PROD, isPaused: async () => false })
    if (g.kind === 'stop') expect(g.reason).not.toBe('dry_run')
    const row = await db.outboundEmail.findUniqueOrThrow({ where: { id: r.outboundId } })
    expect(row.status).not.toBe('suppressed_dry_run')
  })
})
