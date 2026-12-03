import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from './index'

/**
 * The statutory rules the database enforces (S26-T05; 10-architecture §4.4), as ops_app on the local Postgres, each
 * inside a transaction that is always rolled back:
 *   (a) a tax_invoice document that left draft is never cancelled or voided (ops.tax_invoice_never_cancelled);
 *   (b) a tax_invoice client_invoice that left draft is never voided (ops.client_invoice_never_void_after_sent);
 *   (c) the same moves succeed for a proforma in draft;
 *   (d) ops_app cannot DELETE a client_invoice or a document;
 *   (e) a shipment cannot be delivered without its POD (CHECK shipment_delivered_needs_pod).
 *
 *   DATABASE_URL="postgresql://ops_app:…@localhost:54329/<db>?schema=ops" bun test src/triggers.test.ts
 */
function localOpsAppUrl(): string | undefined {
  const raw = process.env.DATABASE_URL
  if (!raw) return undefined
  try {
    const u = new URL(raw)
    return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) && u.username === 'ops_app'
      ? raw
      : undefined
  } catch {
    return undefined
  }
}

const URL_ = localOpsAppUrl()
const ROLLBACK = 'ROLLBACK: rolled back on purpose'

describe.skipIf(!URL_)('statutory triggers · local database as ops_app', () => {
  let db: PrismaClient
  beforeAll(() => {
    db = new PrismaClient({ datasources: { db: { url: URL_! } } })
  })

  afterAll(async () => {
    await db?.$disconnect()
  })

  /** Runs `body` with a fresh order in a transaction that is always rolled back; returns body's error, or null. */
  async function inOrder(
    body: (
      tx: Parameters<Parameters<PrismaClient['$transaction']>[0]>[0],
      o: { id: string; clientId: string }
    ) => Promise<void>
  ) {
    try {
      await db.$transaction(async (tx) => {
        const client = await tx.company.findFirstOrThrow({
          where: { isClient: true },
          select: { id: true },
        })
        const stamp = `${Date.now()}`.slice(-7)
        const e = await tx.enquiry.create({
          data: {
            ref: `ENQ-2097-${stamp}`,
            title: 'Trigger fixture',
            clientId: client.id,
            receivedVia: 'email',
            receivedAt: new Date(),
            stage: 'won',
          },
          select: { id: true },
        })
        const o = await tx.order.create({
          data: {
            ref: `SO-9${stamp}`,
            enquiryId: e.id,
            clientId: client.id,
            clientPoNumber: 'PO-T',
            currency: 'AED',
            orderValue: 1,
            total: 1,
          },
          select: { id: true },
        })
        await body(tx, { id: o.id, clientId: client.id })
        throw new Error(ROLLBACK)
      })
      return null
    } catch (err) {
      return err instanceof Error && err.message === ROLLBACK ? null : (err as Error)
    }
  }

  it('(a) a tax invoice document past draft is never cancelled or voided', async () => {
    for (const to of ['cancelled', 'void'] as const) {
      const err = await inOrder(async (tx, o) => {
        const d = await tx.document.create({
          data: { kind: 'tax_invoice', direction: 'produced', status: 'draft', orderId: o.id },
          select: { id: true },
        })
        await tx.document.update({ where: { id: d.id }, data: { status: 'sent' } })
        await tx.document.update({ where: { id: d.id }, data: { status: to } })
      })
      expect(err?.message).toMatch(to === 'void' ? /never voided/ : /never cancelled/)
    }
  })

  it('(b) a sent tax invoice is never voided; (c) a draft proforma is', async () => {
    const invoice = (
      kind: 'tax_invoice' | 'proforma_advance',
      from: 'sent' | 'overdue' | 'paid' | 'draft'
    ) =>
      inOrder(async (tx, o) => {
        const i = await tx.clientInvoice.create({
          data: {
            kind,
            orderId: o.id,
            clientId: o.clientId,
            currency: 'AED',
            subtotal: 100,
            total: 105,
            amountDue: 105,
            status: 'draft',
          },
          select: { id: true },
        })
        if (from !== 'draft')
          await tx.clientInvoice.update({ where: { id: i.id }, data: { status: from } })
        await tx.clientInvoice.update({ where: { id: i.id }, data: { status: 'void' } })
      })
    for (const from of ['sent', 'overdue', 'paid'] as const)
      expect((await invoice('tax_invoice', from))?.message).toMatch(/never voided/)
    expect(await invoice('proforma_advance', 'draft')).toBeNull()
    expect(await invoice('tax_invoice', 'draft')).toBeNull()
    const doc = await inOrder(async (tx, o) => {
      const d = await tx.document.create({
        data: { kind: 'proforma_invoice', direction: 'produced', status: 'draft', orderId: o.id },
        select: { id: true },
      })
      await tx.document.update({ where: { id: d.id }, data: { status: 'void' } })
    })
    expect(doc).toBeNull()
  })

  it('(d) ops_app cannot delete a client invoice or a document', async () => {
    for (const t of ['client_invoice', 'document'])
      expect(
        (
          await inOrder(
            async (tx) => void (await tx.$executeRawUnsafe(`DELETE FROM ops.${t} WHERE false`))
          )
        )?.message
      ).toMatch(/permission denied/)
  })

  it('(e) a shipment is not delivered without its POD', async () => {
    const err = await inOrder(async (tx, o) => {
      const s = await tx.shipment.create({
        data: { orderId: o.id, label: 'A', seq: 1 },
        select: { id: true },
      })
      await tx.shipment.update({ where: { id: s.id }, data: { status: 'delivered' } })
    })
    expect(err?.message).toMatch(/shipment_delivered_needs_pod/)
    expect(
      await inOrder(async (tx, o) => {
        const s = await tx.shipment.create({
          data: { orderId: o.id, label: 'A', seq: 1 },
          select: { id: true },
        })
        await tx.shipment.update({
          where: { id: s.id },
          data: { status: 'delivered', podDocumentId: '00000000-0000-7000-8000-000000000001' },
        })
      })
    ).toBeNull()
  })
})
