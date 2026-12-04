import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 46 send and the Zoho outbox on the local database (S26-T03, S27-T01): out of step with Zoho, nothing is
 * numbered; in step, the number is Zoho's next, the email is scheduled with the Owner as approver and the push waits
 * for the email; Undo gives the number back and nothing reaches Zoho; once sent, the invoice is sent, its reminders
 * planned and the push released; a mapping error stops the item for a person and "retry" re-queues it; a paused sync
 * parks items until resumed.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
  withScope: () => undefined,
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEvent: async () => true,
  emitEventOrThrow: async () => undefined,
}))
vi.mock('../documents/issue', () => ({ issueVersion: async () => ({}) }))
const thread = {
  mailbox: null as { id: string; address: string } | null,
  source: null,
  contact: { id: '', name: 'Sam', firstName: 'Sam', email: 'accounts@example.test' },
}
vi.mock('../enquiry/client-thread', () => ({ clientThread: async () => thread }))

const send = await import('./invoice-send')
const inv = await import('./invoices')
const outbox = await import('../zoho/outbox')

const GATE = { ok: true, reason: null, missingScopes: [] }

describe.skipIf(!DB_URL)('tax invoice send and the Zoho outbox · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const base = 700000 + Number(stamp.slice(-5))
  const ids = { enquiry: '', order: '', ship: '', pod: '', invoice: '', ref: `SO-7${stamp}` }
  const owner = { id: '', role: 'owner' as const }
  let zohoTop = base - 1
  const fakeClient = {
    listInvoiceNumbers: async () => [`INDUS/INV${zohoTop}`, 'INV-000123'],
  } as never

  beforeAll(async () => {
    const o = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    owner.id = o.id
    const mb = await opsDb.mailbox.findFirstOrThrow({ where: { role: 'client', status: 'live' } })
    thread.mailbox = { id: mb.id, address: mb.address }
    const seq = await su.numberSequence.findUniqueOrThrow({ where: { key: 'tax_invoice' } })
    if (!seq.seededAt) {
      const { seedSequence } = await import('../numbering/sequences')
      await seedSequence('tax_invoice', base, { source: 'test' }, owner)
    } else
      zohoTop =
        Number(
          (await (await import('../numbering/allocate')).peek(opsDb, 'tax_invoice'))!.replace(
            /\D/g,
            ''
          )
        ) - 1
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2096-1${stamp}`,
          title: 'Send fixture',
          clientId: client.id,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'won',
        },
        select: { id: true },
      })
    ).id
    const order = await opsDb.order.create({
      data: {
        ref: ids.ref,
        enquiryId: ids.enquiry,
        clientId: client.id,
        clientPoNumber: 'PO-SEND',
        currency: 'AED',
        orderValue: new Prisma.Decimal(1000),
        vatAmount: new Prisma.Decimal(50),
        total: new Prisma.Decimal(1050),
        stage: 'delivered',
        paymentTermsText: 'Balance 30 days from invoice',
        lines: {
          create: [
            {
              lineNo: 1,
              description: 'Hose assembly',
              qty: new Prisma.Decimal(10),
              uom: 'pcs',
              rate: new Prisma.Decimal(100),
              amount: new Prisma.Decimal(1000),
            },
          ],
        },
      },
      select: { id: true, lines: { select: { id: true } } },
    })
    ids.order = order.id
    ids.pod = (
      await su.document.create({
        data: {
          kind: 'proof_of_delivery',
          direction: 'received',
          status: 'received',
          orderId: ids.order,
        },
        select: { id: true },
      })
    ).id
    ids.ship = (
      await su.shipment.create({
        data: {
          orderId: ids.order,
          label: 'A',
          seq: 1,
          status: 'delivered',
          podDocumentId: ids.pod,
          deliveredAt: new Date(),
          lines: { create: [{ orderLineId: order.lines[0]!.id, qty: new Prisma.Decimal(10) }] },
        },
        select: { id: true },
      })
    ).id
    ids.invoice = await inv.draftTaxInvoice(owner, { orderRef: ids.ref, shipmentId: ids.ship })
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.zoho_push_item WHERE "localId" = $1::uuid`,
        ids.invoice
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.zoho_sync_log WHERE "localId" = $1::uuid`,
        ids.invoice
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.reminder_step WHERE "subjectId" = $1::uuid`,
        ids.invoice
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.outbound_email WHERE "subjectId" = $1::uuid`,
        ids.invoice
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.client_invoice WHERE "orderId" = $1::uuid`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.shipment WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops.document WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops.order_line WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
    })
    await opsDb.integrationConnection.updateMany({
      where: { provider: 'zoho_books' },
      data: { pausedAt: null, pausedById: null },
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  const row = () =>
    opsDb.clientInvoice.findUniqueOrThrow({
      where: { id: ids.invoice },
      select: { status: true, number: true, documentId: true },
    })
  const items = () =>
    opsDb.zohoPushItem.findMany({
      where: { localId: ids.invoice },
      select: {
        id: true,
        status: true,
        idempotencyKey: true,
        errorKind: true,
        nextAttemptAt: true,
      },
    })

  it('out of step with Zoho: refused, nothing numbered', async () => {
    const keep = zohoTop
    zohoTop = keep + 5
    await expect(
      send.approveAndSendClientDoc(owner, ids.invoice, new Date(), {
        client: fakeClient,
        gate: GATE,
      })
    ).rejects.toThrow(/Out of step with Zoho/)
    expect((await row()).number).toBeNull()
    zohoTop = keep
  })

  it('in step: Zoho’s next number, scheduled with the Owner as approver, the push waiting for the email', async () => {
    const out = await send.approveAndSendClientDoc(owner, ids.invoice, new Date(), {
      client: fakeClient,
      gate: GATE,
    })
    expect(out.number).toBe(`INDUS/INV${zohoTop + 1}`)
    expect((await row()).number).toBe(out.number)
    const ob = await opsDb.outboundEmail.findUniqueOrThrow({ where: { id: out.outboundId } })
    expect(ob).toMatchObject({ kind: 'invoice', status: 'scheduled', approvedById: owner.id })
    expect(ob.bodyText).toContain(out.number)
    expect((await items()).map((i) => i.status)).toEqual(['waiting_undo'])
  })

  it('Undo: the number goes back and nothing reaches Zoho', async () => {
    const ob = await opsDb.outboundEmail.findFirstOrThrow({ where: { subjectId: ids.invoice } })
    await su.outboundEmail.update({ where: { id: ob.id }, data: { status: 'cancelled' } })
    await send.onClientDocSettled(ob.id)
    expect(await row()).toMatchObject({ status: 'draft', number: null, documentId: null })
    expect((await items()).map((i) => i.status)).toEqual(['skipped'])
    const { peek } = await import('../numbering/allocate')
    expect(await peek(opsDb, 'tax_invoice')).toBe(`INDUS/INV${zohoTop + 1}`)
  })

  it('sent: invoice sent, reminders planned, the push released; a dry run skips the item', async () => {
    await su.zohoPushItem.deleteMany({ where: { localId: ids.invoice } })
    await su.outboundEmail.deleteMany({ where: { subjectId: ids.invoice, status: 'cancelled' } })
    const out = await send.approveAndSendClientDoc(owner, ids.invoice, new Date(), {
      client: fakeClient,
      gate: GATE,
    })
    await su.outboundEmail.update({
      where: { id: out.outboundId },
      data: { status: 'sent', sentAt: new Date(), gmailMessageId: `g-${stamp}` },
    })
    await send.onClientDocSettled(out.outboundId)
    expect((await row()).status).toBe('sent')
    expect(
      await opsDb.reminderStep.count({ where: { sequence: 'payment', subjectId: ids.invoice } })
    ).toBeGreaterThan(0)
    const [item] = await items()
    expect(item!.status).toBe('queued')
    const r = await outbox.runPushItem(item!.id, async () => ({
      status: 'dry_run',
      summary: 'Dry run',
    }))
    expect(r.status).toBe('skipped')
  })

  it('a mapping error stops for a person; retry re-queues; a paused sync parks items', async () => {
    const id = await outbox.enqueueZohoPush({ kind: 'invoice', localId: ids.invoice, version: 2 })
    const r = await outbox.runPushItem(id, async () => ({
      status: 'error',
      summary: "Tax rate 'Standard 5%' not found in Zoho",
      kind: 'mapping',
    }))
    expect(r.status).toBe('error')
    const it1 = (await items()).find((i) => i.id === id)!
    expect(it1).toMatchObject({ errorKind: 'mapping', nextAttemptAt: null })
    expect(await outbox.retryPushItem(id)).toBe(true)
    const flaky = await outbox.runPushItem(id, async () => {
      throw new Error('socket hang up')
    })
    expect(flaky.status).toBe('queued')
    expect((await items()).find((i) => i.id === id)!.nextAttemptAt).not.toBeNull()
    await su.zohoPushItem.update({ where: { id }, data: { nextAttemptAt: new Date(0) } })
    await opsDb.integrationConnection.upsert({
      where: { provider: 'zoho_books' },
      create: { provider: 'zoho_books' },
      update: {},
    })
    await outbox.pauseZohoSync(owner.id)
    expect((await items()).find((i) => i.id === id)!.status).toBe('paused')
    await outbox.resumeZohoSync()
    expect((await items()).find((i) => i.id === id)!.status).toBe('queued')
    const done = await outbox.runPushItem(id, async () => ({
      status: 'done',
      zohoId: 'z1',
      summary: 'ok',
    }))
    expect(done.status).toBe('done')
  })
})
