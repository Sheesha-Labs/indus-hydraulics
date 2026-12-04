import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import {
  buildQueueWorld,
  cleanQueue,
  localDatabaseUrl,
  type QueueWorld,
} from '../mail-send/testing/fixture'

/**
 * The first-hour walk-through (S35-T01) on the local database: the email the Owner picks is recorded as the
 * walk-through, and the enquiry the pipeline makes from it is a dry run linked back to the walk-through; an
 * enquiry from any other email is real. Skips without a local DB.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))

const { createEnquiryFromBatch } = await import('../enquiry/from-batch')
const { setActor } = await import('../assistant/write-tracked')

const TAG = `s35walk${Date.now()}`

describe.skipIf(!DB_URL)('first-hour walk-through · local database', () => {
  let world: QueueWorld
  let threadId = ''
  const messages: string[] = []
  const batches: string[] = []
  const enquiries: string[] = []
  const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric' }).format(
    new Date()
  )

  async function batchFor(n: number) {
    const messageId = (
      await opsDb.mailMessage.create({
        data: {
          mailboxId: world.salesId,
          threadId,
          gmailMessageId: `g-${TAG}-${n}`,
          direction: 'inbound',
          fromAddress: `buyer@${TAG}.example.test`,
          fromName: 'Sample Buyer',
          toAddresses: [`s04q-${TAG}-sales@example.test`],
          ccAddresses: [],
          subject: `RFQ ${n} — pump spares`,
          bodyText: 'Please quote the attached items.',
          bodyTextHash: randomUUID(),
          sentAt: new Date(),
          labelsApplied: [],
          origin: 'live',
          classification: 'client_enquiry',
        },
        select: { id: true },
      })
    ).id
    messages.push(messageId)
    const batchId = (
      await opsDb.intakeBatch.create({
        data: { source: 'mail', mailMessageId: messageId },
        select: { id: true },
      })
    ).id
    batches.push(batchId)
    await opsDb.intakeLineCandidate.create({
      data: {
        batchId,
        ord: 1,
        description: 'Mechanical seal',
        qty: new Prisma.Decimal(2),
        uom: 'EA',
        confidence: 'sure',
      },
    })
    return { messageId, batchId }
  }

  async function create(batchId: string) {
    const r = await opsDb.$transaction(async (tx) => {
      await setActor(tx, { kind: 'user', id: world.ownerId })
      return createEnquiryFromBatch(tx, {
        batchId,
        actor: { kind: 'user', id: world.ownerId },
        receivedVia: 'email',
        receivedAt: new Date(),
        includePendingConfident: true,
      })
    })
    enquiries.push(r.enquiryId)
    return r.enquiryId
  }

  beforeAll(async () => {
    world = await buildQueueWorld(opsDb, TAG)
    const seq = await opsDb.numberSequence.findUniqueOrThrow({
      where: { key: 'enquiry' },
      select: { seededAt: true },
    })
    if (!seq.seededAt)
      await opsDb.$executeRaw`SELECT ops.seed_number_sequence('enquiry', 9001, '{"source":"local test"}'::jsonb, ${year}, ${world.ownerId}::uuid)`
    threadId = (
      await opsDb.mailThread.create({
        data: { mailboxId: world.salesId, gmailThreadId: `t-${TAG}` },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    const su = new PrismaClient({ datasourceUrl: SUPER })
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      for (const id of messages)
        await t.$executeRawUnsafe(`DELETE FROM ops.walkthrough WHERE "messageId" = $1::uuid`, id)
      for (const id of batches) {
        await t.$executeRawUnsafe(
          `DELETE FROM ops.intake_line_candidate WHERE "batchId" = $1::uuid`,
          id
        )
        await t.$executeRawUnsafe(`DELETE FROM ops.intake_batch WHERE id = $1::uuid`, id)
      }
      for (const id of enquiries) {
        await t.$executeRawUnsafe(`DELETE FROM ops.mail_link WHERE "enquiryId" = $1::uuid`, id)
        await t.$executeRawUnsafe(`DELETE FROM ops.enquiry_line WHERE "enquiryId" = $1::uuid`, id)
        await t.$executeRawUnsafe(`DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`, id)
        await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, id)
      }
    })
    await su.$disconnect()
    await cleanQueue(opsDb, TAG)
    await opsDb.$disconnect()
  })

  it('the picked email makes a dry-run enquiry, linked back to the walk-through', async () => {
    const { messageId, batchId } = await batchFor(1)
    await opsDb.walkthrough.create({ data: { messageId, startedById: world.ownerId } })
    const enquiryId = await create(batchId)
    const e = await opsDb.enquiry.findUniqueOrThrow({ where: { id: enquiryId } })
    expect(e.isDryRun).toBe(true)
    const w = await opsDb.walkthrough.findUniqueOrThrow({ where: { messageId } })
    expect(w.enquiryId).toBe(enquiryId)
  })

  it('any other email makes a real enquiry', async () => {
    const { batchId } = await batchFor(2)
    const enquiryId = await create(batchId)
    const e = await opsDb.enquiry.findUniqueOrThrow({ where: { id: enquiryId } })
    expect(e.isDryRun).toBe(false)
  })
})
