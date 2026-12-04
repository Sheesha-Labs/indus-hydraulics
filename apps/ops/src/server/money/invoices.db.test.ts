import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 46 on the local database (S26-T03): a delivered shipment's tax invoice is drafted with VAT, the advance
 * deducted and the due date from the terms; an undelivered or already invoiced shipment is refused; sending is the
 * Owner's and is refused while the Zoho gate is closed.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const inv = await import('./invoices')

describe.skipIf(!DB_URL)('tax invoices · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', a: '', b: '', pod: '', ref: `SO-8${stamp}` }
  const owner = { id: '', role: 'owner' as const }
  const helper = { id: '', role: 'helper' as const }

  beforeAll(async () => {
    const o = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    owner.id = o.id
    helper.id = o.id
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2098-3${stamp}`,
          title: 'Invoice fixture',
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
        clientPoNumber: 'PO-INV',
        currency: 'AED',
        orderValue: new Prisma.Decimal(10000),
        vatAmount: new Prisma.Decimal(500),
        total: new Prisma.Decimal(10500),
        stage: 'delivered',
        paymentTermsText: '30% advance, balance 60 days from invoice',
        lines: {
          create: [
            {
              lineNo: 1,
              description: 'Ball valve',
              qty: new Prisma.Decimal(4),
              uom: 'pcs',
              rate: new Prisma.Decimal(2500),
              amount: new Prisma.Decimal(10000),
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
    ids.a = (
      await su.shipment.create({
        data: {
          orderId: ids.order,
          label: 'A',
          seq: 1,
          status: 'delivered',
          podDocumentId: ids.pod,
          deliveredAt: new Date(),
          lines: { create: [{ orderLineId: order.lines[0]!.id, qty: new Prisma.Decimal(4) }] },
        },
        select: { id: true },
      })
    ).id
    ids.b = (
      await su.shipment.create({
        data: { orderId: ids.order, label: 'B', seq: 2, status: 'in_transit' },
        select: { id: true },
      })
    ).id
    await su.clientInvoice.create({
      data: {
        kind: 'proforma_advance',
        orderId: ids.order,
        clientId: client.id,
        currency: 'AED',
        subtotal: 3000,
        total: 3150,
        amountDue: 3150,
        amountPaid: 3150,
        status: 'paid',
        number: `INDUS/PI9${stamp}`,
      },
    })
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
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
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('drafts the delivered shipment with VAT, the advance and the due date; refuses the rest', async () => {
    await expect(
      inv.draftTaxInvoice(owner, { orderRef: ids.ref, shipmentId: ids.b })
    ).rejects.toThrow(/once it is delivered/)
    const id = await inv.draftTaxInvoice(owner, { orderRef: ids.ref, shipmentId: ids.a })
    const c = await opsDb.clientInvoice.findUniqueOrThrow({ where: { id } })
    expect([
      c.subtotal.toFixed(2),
      c.vatAmount.toFixed(2),
      c.total.toFixed(2),
      c.advanceDeducted.toFixed(2),
      c.amountDue.toFixed(2),
      c.vatTreatment,
    ]).toEqual(['10000.00', '500.00', '10500.00', '3150.00', '7350.00', 'standard'])
    const due = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10)
    expect(c.dueAt?.toISOString().slice(0, 10)).toBe(due)
    await expect(
      inv.draftTaxInvoice(owner, { orderRef: ids.ref, shipmentId: ids.a })
    ).rejects.toThrow(/already has a tax invoice/)
    const v = (await inv.invoicesView(ids.ref))!
    expect(v.drafts[0]!.amounts.amountDue).toBe('7350.00')
    expect(v.gate.ok).toBe(false)
    await expect(inv.approveTaxInvoice(helper, id)).rejects.toThrow(/Only Krishan/)
    await expect(inv.approveTaxInvoice(owner, id)).rejects.toThrow(
      /Zoho Books is not connected|invoice access|dry run/
    )
    await inv.discardDraftInvoice(owner, id)
    expect((await opsDb.clientInvoice.findUniqueOrThrow({ where: { id } })).status).toBe('void')
  })
})
