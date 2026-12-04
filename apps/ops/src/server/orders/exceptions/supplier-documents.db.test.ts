import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../../mail-send/testing/fixture'

/**
 * Board 200 on the local database (S28-T06): an invoice with a charge not on the PO is a mismatch, opens the
 * exception and holds the PO's payment ("Supplier invoice mismatch · +EUR 1,100 not on the PO"); the query is drafted
 * from purchase@ without the client's PO; a Helper cannot accept; the Owner's acceptance agrees the surcharge, books
 * the cost, resolves the exception and lifts the hold. Board 71 shows the invoice state. A packing list far from the
 * booking is flagged.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const requests: Array<{ actionKey: string; subjectId: string }> = []
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../../inngest/emit', () => ({
  emitEventOrThrow: async () => undefined,
  emitEvent: async () => true,
}))
vi.mock('../../assistant/request', () => ({
  requestAction: async (r: { actionKey: string; subjectId: string }) => {
    requests.push(r)
    return 'id'
  },
}))

const sd = await import('./supplier-documents')
const pay = await import('../../money/payments')
const { chainView } = await import('../matching')

describe.skipIf(!DB_URL)('supplier documents · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', po: '', contact: '', payment: '', ref: `SO-3${stamp}` }
  const owner = { id: '', role: 'owner' as const }
  const helper = { id: '', role: 'helper' as const }

  beforeAll(async () => {
    process.env.OPS_TOKEN_KEYS ??= JSON.stringify({ t1: Buffer.alloc(32, 7).toString('base64') })
    process.env.OPS_TOKEN_KEY_ACTIVE ??= 't1'
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    helper.id = owner.id
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    const supplier = await opsDb.company.findFirstOrThrow({
      where: { isClient: false },
      select: { id: true },
    })
    ids.contact = (
      await opsDb.contact.create({
        data: { companyId: supplier.id, firstName: 'Pat', email: `pat${stamp}@supplier.example` },
        select: { id: true },
      })
    ).id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2092-3${stamp}`,
          title: 'Supplier documents fixture',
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
        clientPoNumber: `PO-CL-${stamp}`,
        currency: 'EUR',
        orderValue: new Prisma.Decimal('120000'),
        total: new Prisma.Decimal('120000'),
        stage: 'shipped',
        lines: {
          create: [
            {
              lineNo: 1,
              description: 'Globe valve',
              qty: new Prisma.Decimal(10),
              uom: 'pcs',
              rate: new Prisma.Decimal(6000),
              amount: new Prisma.Decimal(60000),
            },
            {
              lineNo: 2,
              description: 'Check valve',
              qty: new Prisma.Decimal(4),
              uom: 'pcs',
              rate: new Prisma.Decimal(15000),
              amount: new Prisma.Decimal(60000),
            },
          ],
        },
        shipments: {
          create: [{ label: 'A', seq: 1, status: 'in_transit', grossKg: new Prisma.Decimal(400) }],
        },
      },
      select: { id: true, lines: { orderBy: { lineNo: 'asc' }, select: { id: true } } },
    })
    ids.order = order.id
    ids.po = (
      await opsDb.supplierPo.create({
        data: {
          orderId: ids.order,
          supplierId: supplier.id,
          contactId: ids.contact,
          number: `INDUS/PO3${stamp}`,
          status: 'shipped',
          currency: 'EUR',
          total: new Prisma.Decimal('103080'),
          holdUntilClientAdvance: false,
          lines: {
            create: [
              {
                orderLineId: order.lines[0]!.id,
                position: 1,
                description: 'Globe valve',
                qty: new Prisma.Decimal(10),
                unitPrice: new Prisma.Decimal(5000),
                amount: new Prisma.Decimal(50000),
              },
              {
                orderLineId: order.lines[1]!.id,
                position: 2,
                description: 'Check valve',
                qty: new Prisma.Decimal(4),
                unitPrice: new Prisma.Decimal(13270),
                amount: new Prisma.Decimal(53080),
              },
            ],
          },
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      for (const [table, col, id] of [
        ['supplier_po_adjustment', 'supplierPoId', ids.po],
        ['supplier_payment', 'supplierPoId', ids.po],
        ['supplier_invoice', 'supplierPoId', ids.po],
        ['document', 'subjectId', ids.po],
        ['order_exception', 'orderId', ids.order],
        ['order_cost', 'orderId', ids.order],
        ['supplier_po_line', 'supplierPoId', ids.po],
        ['supplier_po', 'orderId', ids.order],
        ['shipment', 'orderId', ids.order],
        ['order_line', 'orderId', ids.order],
        ['activity_event', 'enquiryId', ids.enquiry],
      ] as const)
        await t.$executeRawUnsafe(`DELETE FROM ops.${table} WHERE "${col}" = $1::uuid`, id)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops.contact WHERE id = $1::uuid`, ids.contact)
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('an unagreed charge is a mismatch that holds the payment', async () => {
    ids.payment = await pay.preparePayment(
      { kind: 'user', id: owner.id, role: 'owner' },
      { supplierPoId: ids.po, kind: 'balance', amount: '103080', trigger: 'other' }
    )
    expect((await chainView(ids.po)).supplierInvoice).toBe('awaited')
    await sd.recordSupplierInvoice(owner, {
      supplierPoId: ids.po,
      number: `INV-${stamp}`,
      currency: 'EUR',
      total: '104180',
      charges: [{ label: 'Alloy surcharge', amount: '1100' }],
    })
    const inv = await opsDb.supplierInvoice.findFirstOrThrow({ where: { supplierPoId: ids.po } })
    expect(inv).toMatchObject({ status: 'mismatch' })
    expect(inv.mismatchAmount!.toFixed(0)).toBe('1100')
    expect(inv.mismatchNote).toBe('+EUR 1,100 · Alloy surcharge not on the PO')
    const payment = await opsDb.supplierPayment.findUniqueOrThrow({
      where: { id: ids.payment },
      select: { status: true, checks: true },
    })
    expect(payment.status).toBe('blocked')
    expect(
      (payment.checks as Array<{ key: string; detail: string }>).find(
        (c) => c.key === 'proforma_or_invoice_match'
      )!.detail
    ).toBe('Supplier invoice mismatch · +EUR 1,100 not on the PO')
    expect((await chainView(ids.po)).supplierInvoice).toBe('mismatch')
    const v = (await sd.supplierDocumentsView(ids.ref, { role: 'owner', canSeeMargins: true }))!
    expect(v.exceptionId).toBeTruthy()
    expect(v.pos[0]!.invoice).toBe('mismatch')
  })

  it('drafts the query without the client PO; only the Owner accepts; acceptance lifts the hold', async () => {
    const v = (await sd.supplierDocumentsView(ids.ref, { role: 'owner', canSeeMargins: true }))!
    await sd.queryInvoiceMismatch(owner, v.exceptionId!)
    const q = (await sd.supplierDocumentsView(ids.ref, { role: 'owner', canSeeMargins: true }))!
      .emails[0]!
    expect(q).toMatchObject({
      purpose: 'invoice_query',
      mailbox: 'purchase',
      kind: 'supplier_invoice_query',
      supplierPoId: ids.po,
    })
    expect(q.body).toContain('Alloy surcharge not on the PO')
    expect(q.body).not.toContain(`PO-CL-${stamp}`)
    await expect(sd.acceptInvoiceVariance(helper, v.exceptionId!)).rejects.toThrow(/Only the Owner/)
    await sd.acceptInvoiceVariance(owner, v.exceptionId!)
    expect(
      (await opsDb.supplierInvoice.findFirstOrThrow({ where: { supplierPoId: ids.po } })).status
    ).toBe('accepted')
    const adj = await opsDb.supplierPoAdjustment.findFirstOrThrow({
      where: { supplierPoId: ids.po, kind: 'surcharge' },
    })
    expect(adj).toMatchObject({ status: 'agreed', currency: 'EUR' })
    expect(await opsDb.orderCost.count({ where: { orderId: ids.order, kind: 'supplier' } })).toBe(1)
    const payment = await opsDb.supplierPayment.findUniqueOrThrow({
      where: { id: ids.payment },
      select: { checks: true },
    })
    expect(
      (payment.checks as Array<{ key: string; detail: string; status: string }>).find(
        (c) => c.key === 'proforma_or_invoice_match'
      )!.status
    ).toBe('pass')
    const after = (await sd.supplierDocumentsView(ids.ref, { role: 'owner', canSeeMargins: true }))!
    expect(after.status).toBe('resolved')
    expect((await chainView(ids.po)).supplierInvoice).toBe('matched')
  })

  it('flags a packing list more than 5% from the booking', async () => {
    expect(
      await sd.recordPackingList(owner, {
        supplierPoId: ids.po,
        number: `PL-${stamp}`,
        cases: 3,
        grossKg: '440',
      })
    ).toEqual({ deltaPct: 10 })
    const v = (await sd.supplierDocumentsView(
      ids.ref,
      { role: 'owner', canSeeMargins: true },
      ids.po
    ))!
    expect(v.packing).toMatchObject({ grossKg: '440', bookedKg: '400.0', deltaPct: 10 })
  })
})
