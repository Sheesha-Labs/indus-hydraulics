import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Technical queries on the local database (S32-T03): TQ refs per tender from the numbering service (TQ-01, TQ-02;
 * another tender starts at TQ-01 again); a supplier question on a tender becomes a TQ and is marked bundled; Mark
 * posted needs the buyer text and the right version; an answer with a spec change updates the line and emits the
 * line change the RFQ follow-up reads; a quantity change becomes an addendum; the buyer-bound scan blocks a
 * supplier's name.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const emitted: Array<{ name: string; data: unknown }> = []
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string; data: unknown }) => void emitted.push(e),
  emitEvent: async (e: { name: string; data: unknown }) => (emitted.push(e), true),
}))
vi.mock('../../inngest/emit-batch', () => ({ emitEvents: async () => 0 }))

const q = await import('./queries')
const { tqScanReason } = await import('../assistant/actions/tender-query-draft')
const { enquiryDenyList } = await import('../identity/client-bound')

describe.skipIf(!DB_URL)('technical queries · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const owner = { id: '', role: 'owner' as const }
  const ids = {
    buyer: '',
    supplier: '',
    e1: '',
    e2: '',
    t1: '',
    t2: '',
    line: '',
    rfq: '',
    recipient: '',
    mailbox: '',
    thread: '',
    message: '',
    sq: '',
  }

  beforeAll(async () => {
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    ids.buyer = (
      await opsDb.company.create({ data: { name: `Sample Buyer Co ${stamp}`, isClient: true } })
    ).id
    ids.supplier = (
      await opsDb.company.create({
        data: {
          name: `Sample Supplier GmbH ${stamp}`,
          isSupplier: true,
          domains: [`s${stamp}.example.test`],
        },
      })
    ).id
    const mk = async (n: number) =>
      (
        await opsDb.enquiry.create({
          data: {
            ref: `ENQ-2097-${stamp}${n}`,
            title: `TQ fixture ${n}`,
            clientId: ids.buyer,
            receivedVia: 'email',
            receivedAt: new Date(),
            stage: 'sourcing',
            isTender: true,
            ...(n === 1
              ? {
                  lines: {
                    create: { no: 10, description: 'Shale shaker screen API 140', qty: '40' },
                  },
                }
              : {}),
          },
          select: { id: true },
        })
      ).id
    ids.e1 = await mk(1)
    ids.e2 = await mk(2)
    ids.line = (await opsDb.enquiryLine.findFirstOrThrow({ where: { enquiryId: ids.e1 } })).id
    const tender = async (e: string, n: number) =>
      (
        await opsDb.tender.create({
          data: {
            enquiryId: e,
            tenderRef: `TND/TEST/${stamp}${n}`,
            buyerCompanyId: ids.buyer,
            closingAt: new Date(Date.now() + 9 * 86_400_000),
          },
        })
      ).id
    ids.t1 = await tender(ids.e1, 1)
    ids.t2 = await tender(ids.e2, 2)
    ids.rfq = (
      await opsDb.supplierRfq.create({
        data: {
          ref: `IH-RFQ-9915-P${stamp}`,
          enquiryId: ids.e1,
          status: 'sent',
          lines: {
            create: { lineId: ids.line, position: 1, qtyAsked: '40', sentDescription: 'Screen' },
          },
          recipients: { create: { supplierId: ids.supplier, status: 'sent', sentAt: new Date() } },
        },
        select: { id: true, recipients: { select: { id: true } } },
      })
    ).id
    ids.recipient = (
      await opsDb.supplierRfqRecipient.findFirstOrThrow({ where: { rfqId: ids.rfq } })
    ).id
    ids.mailbox = (
      await opsDb.mailbox.findFirstOrThrow({ where: { role: 'supplier' }, select: { id: true } })
    ).id
    ids.thread = (
      await opsDb.mailThread.create({
        data: { mailboxId: ids.mailbox, gmailThreadId: `tq-${stamp}` },
      })
    ).id
    ids.message = (
      await opsDb.mailMessage.create({
        data: {
          mailboxId: ids.mailbox,
          threadId: ids.thread,
          gmailMessageId: `tq-${stamp}`,
          direction: 'inbound',
          fromAddress: `sales@s${stamp}.example.test`,
          subject: 'RE: RFQ',
          sentAt: new Date(),
        },
      })
    ).id
    ids.sq = (
      await opsDb.supplierQuestion.create({
        data: {
          recipientId: ids.recipient,
          lineId: ids.line,
          sourceMessageId: ids.message,
          question: 'API 140 screens are discontinued; is API 120 acceptable?',
        },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      const e = [ids.e1, ids.e2]
      await t.$executeRawUnsafe(
        `DELETE FROM ops.issued_number WHERE "sequenceKey" = 'tender_query' AND scope = ANY($1::text[])`,
        [ids.t1, ids.t2]
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.number_counter WHERE "sequenceKey" = 'tender_query' AND scope = ANY($1::text[])`,
        [ids.t1, ids.t2]
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.tender_addendum WHERE "tenderId" = ANY($1::uuid[])`,
        [ids.t1, ids.t2]
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.tender_query WHERE "tenderId" = ANY($1::uuid[])`, [
        ids.t1,
        ids.t2,
      ])
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_question WHERE id = $1::uuid`, ids.sq)
      await t.$executeRawUnsafe(`DELETE FROM ops.mail_message WHERE id = $1::uuid`, ids.message)
      await t.$executeRawUnsafe(`DELETE FROM ops.mail_thread WHERE id = $1::uuid`, ids.thread)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_rfq_line WHERE "rfqId" = $1::uuid`,
        ids.rfq
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_rfq_recipient WHERE "rfqId" = $1::uuid`,
        ids.rfq
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_rfq WHERE id = $1::uuid`, ids.rfq)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = ANY($1::uuid[])`,
        e
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.tender WHERE "enquiryId" = ANY($1::uuid[])`, e)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.enquiry_line WHERE "enquiryId" = ANY($1::uuid[])`,
        e
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.search_document WHERE "recordId" = ANY($1::uuid[])`,
        [...e, ids.buyer, ids.supplier]
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = ANY($1::uuid[])`, e)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = ANY($1::uuid[])`, [
        ids.buyer,
        ids.supplier,
      ])
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('numbers TQs per tender from the numbering service', async () => {
    const a = await opsDb.$transaction((tx) =>
      q.createTq(
        tx,
        ids.t2,
        { origin: 'ours', question: 'Confirm the paint system for line 1' },
        { kind: 'user', id: owner.id }
      )
    )
    const b = await opsDb.$transaction((tx) =>
      q.createTq(
        tx,
        ids.t2,
        { origin: 'buyer', question: 'Buyer asks for the country of origin' },
        { kind: 'user', id: owner.id }
      )
    )
    expect([a.ref, b.ref]).toEqual(['TQ-01', 'TQ-02'])
    await expect(
      opsDb.$transaction((tx) =>
        q.createTq(tx, ids.t2, { origin: 'ours', question: 'x' }, { kind: 'user', id: owner.id })
      )
    ).rejects.toThrow(/Write the question/)
  })

  it('a supplier question on a tender becomes TQ-01 of that tender and is marked bundled', async () => {
    const tqs = await q.routeTenderQuestions(ids.e1, [ids.sq])
    expect(tqs.map((x) => x.ref)).toEqual(['TQ-01'])
    const tq = await opsDb.tenderQuery.findUniqueOrThrow({ where: { id: tqs[0]!.id } })
    expect(tq).toMatchObject({
      origin: 'supplier',
      fromSupplierId: ids.supplier,
      lineId: ids.line,
      status: 'draft',
      channel: 'portal',
    })
    expect((await opsDb.supplierQuestion.findUniqueOrThrow({ where: { id: ids.sq } })).status).toBe(
      'bundled'
    )
    expect(await q.routeTenderQuestions(ids.e1, [ids.sq])).toEqual([])
  })

  it('the buyer-bound scan blocks a supplier name, a domain or a price', async () => {
    const deny = await enquiryDenyList(ids.e1)
    expect(
      tqScanReason(
        `Ref TND, item 10: Sample Supplier GmbH ${stamp} says API 140 is discontinued.`,
        deny
      )
    ).toMatch(/names a supplier/)
    expect(tqScanReason(`Ref TND, item 10: see s${stamp}.example.test`, deny)).toMatch(
      /names a supplier/
    )
    expect(tqScanReason('Ref TND, item 10: the price of API 120 is lower.', deny)).toMatch(/price/)
    expect(
      tqScanReason(
        'Ref TND, item 10: API 140 screens are discontinued. Is API 120 acceptable?',
        deny
      )
    ).toBeNull()
  })

  it('Mark posted needs the buyer text and the current version', async () => {
    const tq = await opsDb.tenderQuery.findFirstOrThrow({ where: { tenderId: ids.t1 } })
    await expect(
      opsDb.$transaction((tx) =>
        q.markTqPosted(tx, tq.id, { postedAt: new Date(), version: tq.version }, owner)
      )
    ).rejects.toThrow(/Approve the buyer/)
    await opsDb.$transaction((tx) =>
      q.setTqBuyerText(tx, tq.id, 'Ref TND, item 10: Is API 120 acceptable?', tq.version)
    )
    await expect(
      opsDb.$transaction((tx) =>
        q.markTqPosted(tx, tq.id, { postedAt: new Date(), version: tq.version }, owner)
      )
    ).rejects.toThrow(/changed this TQ/)
    await opsDb.$transaction((tx) =>
      q.markTqPosted(tx, tq.id, { postedAt: new Date(), version: tq.version + 1 }, owner)
    )
    expect((await opsDb.tenderQuery.findUniqueOrThrow({ where: { id: tq.id } })).status).toBe(
      'posted'
    )
  })

  it('an answer with a spec change updates the line and emits the line change for the suppliers', async () => {
    const tq = await opsDb.tenderQuery.findFirstOrThrow({ where: { tenderId: ids.t1 } })
    emitted.length = 0
    const r = await q.recordTqAnswer(
      tq.id,
      {
        answer: 'API 120 accepted',
        answeredAt: new Date(),
        effect: { lineSpec: 'API 120 accepted (TQ-01)' },
        version: tq.version,
      },
      owner
    )
    expect(r.relayed).toBe(1)
    expect((await opsDb.enquiryLine.findUniqueOrThrow({ where: { id: ids.line } })).specNotes).toBe(
      'API 120 accepted (TQ-01)'
    )
    expect(emitted.map((e) => e.name)).toContain('ops/enquiry.lines.changed')
    const after = await opsDb.tenderQuery.findUniqueOrThrow({ where: { id: tq.id } })
    expect(after).toMatchObject({
      status: 'answered',
      effectNote: 'Spec updated; relayed to 1 supplier',
    })
  })

  it('a quantity change becomes an addendum, not an edit', async () => {
    const tq = await opsDb.$transaction((tx) =>
      q.createTq(
        tx,
        ids.t1,
        { origin: 'buyer', question: 'Buyer revises the screens quantity', lineId: ids.line },
        { kind: 'user', id: owner.id }
      )
    )
    await su.$executeRawUnsafe(
      `UPDATE ops.tender_query SET status = 'posted' WHERE id = $1::uuid`,
      tq.id
    )
    const v = (await opsDb.tenderQuery.findUniqueOrThrow({ where: { id: tq.id } })).version
    await q.recordTqAnswer(
      tq.id,
      { answer: 'Quantity is 60', answeredAt: new Date(), effect: { quantity: '60' }, version: v },
      owner
    )
    const add = await opsDb.tenderAddendum.findFirstOrThrow({ where: { tenderId: ids.t1 } })
    expect(add.changes).toEqual([{ kind: 'quantity', lineId: ids.line, qty: '60' }])
    expect(
      (await opsDb.enquiryLine.findUniqueOrThrow({ where: { id: ids.line } })).qty.toString()
    ).toBe('40')
  })
})
