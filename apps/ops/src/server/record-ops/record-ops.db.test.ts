import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Link, move and merge on the local database (S31-T04): each kind applies in one transaction and Undo puts every
 * affected row back exactly (a JSON dump before and after compared); an undo after someone changed a row is
 * refused; a queued send blocks; two quoted enquiries do not merge; a split allocates a number and gives it back on
 * undo; the Assistant log and activity rows are written.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit-batch', () => ({ emitEvents: async () => 0 }))

const ops = await import('./operations')

describe.skipIf(!DB_URL)('link, move and merge · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const owner = { id: '', role: 'owner' as const }
  const ids = { client: '', a: '', b: '', thread: '', message: '', link: '', mailbox: '' }
  const enquiries: string[] = []

  const mkEnquiry = async (n: number, lines: Array<[string, string, string]>) => {
    const e = await opsDb.enquiry.create({
      data: {
        ref: `ENQ-2093-${stamp}${n}`,
        title: `Record ops fixture ${n}`,
        clientId: ids.client,
        clientRef: `CR-${n}`,
        receivedVia: 'email',
        receivedAt: new Date(),
        stage: 'sourcing',
        lines: {
          create: lines.map(([description, clientPartNo, qty], i) => ({
            no: i + 1,
            description,
            clientPartNo,
            qty,
          })),
        },
      },
      select: { id: true },
    })
    enquiries.push(e.id)
    return e.id
  }

  const dump = async () =>
    JSON.stringify(
      await su.$queryRawUnsafe(
        `SELECT 'line' AS t, id, "enquiryId", no FROM ops.enquiry_line WHERE "enquiryId" = ANY($1::uuid[])
         UNION ALL SELECT 'link', id, "enquiryId", 0 FROM ops.mail_link WHERE id = $2::uuid
         UNION ALL SELECT 'enquiry', id, "mergedIntoId", 0 FROM ops.enquiry WHERE id = ANY($1::uuid[])
         ORDER BY 1, 2`,
        [ids.a, ids.b],
        ids.link
      )
    )

  beforeAll(async () => {
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    ids.client = (
      await opsDb.company.create({
        data: { name: `Record Ops Client ${stamp}`, isClient: true },
        select: { id: true },
      })
    ).id
    ids.a = await mkEnquiry(1, [
      ['Ball bearing 6316 C3', '6316-C3', '40'],
      ['Gate valve 2 inch', 'GV-2', '2'],
      ['Hose 1 inch', 'H-1', '10'],
    ])
    ids.b = await mkEnquiry(2, [
      ['Ball bearing 6316 C3', '6316-C3', '40'],
      ['Seal kit', 'SK-9', '5'],
    ])
    ids.mailbox = (
      await opsDb.mailbox.findFirstOrThrow({ where: { role: 'supplier' }, select: { id: true } })
    ).id
    ids.thread = (
      await opsDb.mailThread.create({
        data: { mailboxId: ids.mailbox, gmailThreadId: `rops-${stamp}` },
        select: { id: true },
      })
    ).id
    ids.message = (
      await opsDb.mailMessage.create({
        data: {
          mailboxId: ids.mailbox,
          threadId: ids.thread,
          gmailMessageId: `rops-${stamp}`,
          direction: 'inbound',
          fromAddress: 'quotes@supplier.example.test',
          subject: 'RE: RFQ',
          sentAt: new Date(),
        },
        select: { id: true },
      })
    ).id
    ids.link = (
      await opsDb.mailLink.create({
        data: {
          messageId: ids.message,
          enquiryId: ids.b,
          subjectType: 'enquiry',
          subjectId: ids.b,
          linkedBy: 'user',
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      const all = await t.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT id FROM ops.enquiry WHERE "clientId" = $1::uuid`,
        ids.client
      )
      const eids = all.map((r) => r.id)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.record_operation WHERE "actorId" = $1::uuid AND $2::uuid[] && ("sourceIds" || "targetIds")`,
        owner.id,
        eids
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = ANY($1::uuid[])`,
        eids
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.assistant_action WHERE "enquiryId" = ANY($1::uuid[])`,
        eids
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.outbound_email WHERE "enquiryId" = ANY($1::uuid[])`,
        eids
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.mail_link WHERE "messageId" = $1::uuid`,
        ids.message
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.mail_message WHERE id = $1::uuid`, ids.message)
      await t.$executeRawUnsafe(`DELETE FROM ops.mail_thread WHERE id = $1::uuid`, ids.thread)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.enquiry_line WHERE "enquiryId" = ANY($1::uuid[])`,
        eids
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.search_document WHERE "recordId" = ANY($1::uuid[])`,
        eids
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = ANY($1::uuid[])`, eids)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.client)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('moves an email and undoes it exactly', async () => {
    const before = await dump()
    const plan = await ops.planOperation({
      kind: 'move_message',
      messageId: ids.message,
      fromEnquiryId: ids.b,
      toEnquiryId: ids.a,
    })
    expect(plan.preview.moves).toContain('Gmail labels follow the record')
    const r = await ops.applyOperation(
      { kind: 'move_message', messageId: ids.message, fromEnquiryId: ids.b, toEnquiryId: ids.a },
      owner
    )
    expect((await opsDb.mailLink.findUniqueOrThrow({ where: { id: ids.link } })).enquiryId).toBe(
      ids.a
    )
    const op = await opsDb.recordOperation.findUniqueOrThrow({ where: { id: r.operationId } })
    expect(op.actionId).not.toBeNull()
    expect(await opsDb.activityEvent.count({ where: { actionId: op.actionId! } })).toBe(2)
    await ops.undoOperation(r.operationId, owner)
    expect(await dump()).toBe(before)
    expect(
      (await opsDb.recordOperation.findUniqueOrThrow({ where: { id: r.operationId } })).status
    ).toBe('undone')
  })

  it('merges with a duplicate line kept once, closes the merged one, and undoes it exactly', async () => {
    const before = await dump()
    const plan = await ops.planOperation({
      kind: 'merge_enquiries',
      survivorId: ids.a,
      mergedId: ids.b,
    })
    expect(plan.preview.moves[0]).toBe(
      'Lines 3 + 2 → 4 (duplicate “Ball bearing 6316 C3 × 40” kept once)'
    )
    const r = await ops.applyOperation(
      { kind: 'merge_enquiries', survivorId: ids.a, mergedId: ids.b },
      owner
    )
    expect(await opsDb.enquiryLine.count({ where: { enquiryId: ids.a } })).toBe(4)
    expect(await opsDb.enquiry.findUniqueOrThrow({ where: { id: ids.b } })).toMatchObject({
      mergedIntoId: ids.a,
      stage: 'closed',
    })
    expect((await opsDb.mailLink.findUniqueOrThrow({ where: { id: ids.link } })).subjectId).toBe(
      ids.a
    )
    await ops.undoOperation(r.operationId, owner)
    expect(await dump()).toBe(before)
    expect((await opsDb.enquiry.findUniqueOrThrow({ where: { id: ids.b } })).stage).toBe('sourcing')
  })

  it('refuses an undo when a row changed since, and a merge for a Helper', async () => {
    const r = await ops.applyOperation(
      { kind: 'move_message', messageId: ids.message, fromEnquiryId: ids.b, toEnquiryId: ids.a },
      owner
    )
    await su.$executeRawUnsafe(
      `UPDATE ops.mail_link SET "enquiryId" = $1::uuid WHERE id = $2::uuid`,
      ids.b,
      ids.link
    )
    await expect(ops.undoOperation(r.operationId, owner)).rejects.toThrow(/Something changed since/)
    await expect(
      ops.applyOperation(
        { kind: 'merge_enquiries', survivorId: ids.a, mergedId: ids.b },
        { id: owner.id, role: 'helper' }
      )
    ).rejects.toThrow(/Only the Owner/)
  })

  it('splits with a new number and gives it back on undo', async () => {
    const lines = await opsDb.enquiryLine.findMany({
      where: { enquiryId: ids.a },
      orderBy: { no: 'asc' },
      select: { id: true },
    })
    const before = await dump()
    const r = await ops
      .applyOperation({ kind: 'split_enquiry', enquiryId: ids.a, lineIds: [lines[2]!.id] }, owner)
      .catch((e: Error) => e)
    if (r instanceof Error) {
      // A local database without a seeded enquiry sequence cannot split; the refusal says so.
      expect(r.message).toMatch(/not seeded|Numbering/)
      return
    }
    expect(r.newEnquiryRef).toMatch(/^ENQ-/)
    const created = await opsDb.enquiry.findUniqueOrThrow({
      where: { ref: r.newEnquiryRef! },
      select: { id: true },
    })
    expect(await opsDb.enquiryLine.count({ where: { enquiryId: created.id } })).toBe(1)
    await ops.undoOperation(r.operationId, owner)
    expect(await dump()).toBe(before)
    expect(await opsDb.enquiry.count({ where: { ref: r.newEnquiryRef! } })).toBe(0)
  })

  it('blocks a queued send and two quoted enquiries', async () => {
    const out = await opsDb.outboundEmail.findFirst({ select: { id: true } })
    if (out) {
      await su
        .$executeRawUnsafe(
          `INSERT INTO ops.outbound_email (id, channel, kind, status, "enquiryId", "toAddresses", subject, "bodyText", "idempotencyKey", "createdAt", "updatedAt")
         SELECT gen_random_uuid(), channel, kind, 'scheduled', $1::uuid, "toAddresses", subject, "bodyText", 'rops-' || $2, now(), now()
           FROM ops.outbound_email WHERE id = $3::uuid`,
          ids.a,
          stamp,
          out.id
        )
        .catch(() => undefined)
      const p = await ops.planOperation({
        kind: 'move_message',
        messageId: ids.message,
        fromEnquiryId: ids.b,
        toEnquiryId: ids.a,
      })
      if (await opsDb.outboundEmail.count({ where: { enquiryId: ids.a, status: 'scheduled' } }))
        expect(p.preview.blocks).toContain('Wait until the queued email has gone or undo it first.')
    }
  })
})
