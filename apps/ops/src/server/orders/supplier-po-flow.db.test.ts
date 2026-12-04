import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * #28 on the local database (S24-T04): a won order gets one draft PO per selected supplier quote, at the offer's
 * price with the description the supplier saw on the RFQ; the PO and its cover carry no client identifier; a PO is
 * held until the client's advance; only the Owner can be recorded as its approver (database trigger); its status
 * moves only through the machine.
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
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async () => undefined,
  emitEvent: async () => true,
}))
vi.mock('../assistant/request', () => ({
  requestAction: async (r: { actionKey: string; subjectId: string }) => {
    requests.push(r)
    return 'id'
  },
}))

const { draftSupplierPos, poInputs, poDocument } = await import('./supplier-po-flow')
const { changeSupplierPoStatus } = await import('./supplier-pos')

describe.skipIf(!DB_URL)('supplier POs (#28) · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', quote: '', client: '', clientName: '' }

  beforeAll(async () => {
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true, name: true },
    })
    const supplier = await opsDb.company.findFirstOrThrow({
      where: { isClient: false, id: { not: client.id } },
      select: { id: true },
    })
    ids.client = client.id
    ids.clientName = client.name
    const e = await opsDb.enquiry.create({
      data: {
        ref: `ENQ-2099-1${stamp}`,
        title: 'Supplier PO fixture',
        clientId: client.id,
        receivedVia: 'email',
        receivedAt: new Date(),
        stage: 'won',
        lines: {
          create: [
            {
              no: 1,
              description: `Trim set for ${client.name}`,
              qty: new Prisma.Decimal(4),
              uom: 'EA',
              status: 'quoted',
            },
          ],
        },
      },
      select: { id: true, lines: { select: { id: true } } },
    })
    ids.enquiry = e.id
    const sq = await opsDb.supplierQuote.create({
      data: {
        enquiryId: e.id,
        supplierId: supplier.id,
        supplierRef: `OFF-${stamp}`,
        status: 'confirmed',
        currency: 'EUR',
        incoterm: 'FCA',
        paymentTerms: '30% WITH ORDER, 70% BEFORE DISPATCH',
        validUntil: new Date(Date.now() + 20 * 86_400_000),
        receivedAt: new Date(),
        lines: {
          create: [
            {
              enquiryLineId: e.lines[0]!.id,
              offeredPartNo: 'TS-2-300',
              offeredDescription: 'Trim set 2 inch CL300',
              unitPrice: new Prisma.Decimal('850'),
            },
          ],
        },
      },
      select: { id: true, lines: { select: { id: true } } },
    })
    ids.quote = sq.id
    await opsDb.enquiryLine.update({
      where: { id: e.lines[0]!.id },
      data: { selectedQuoteLineId: sq.lines[0]!.id },
    })
    ids.order = (
      await opsDb.order.create({
        data: {
          ref: `SO-7${stamp}`,
          enquiryId: e.id,
          clientId: client.id,
          clientPoNumber: 'PO-TEST-28',
          currency: 'USD',
          orderValue: new Prisma.Decimal('5000'),
          total: new Prisma.Decimal('5000'),
          advancePct: new Prisma.Decimal('30'),
          advanceAmount: new Prisma.Decimal('1500'),
          lines: {
            create: [
              {
                lineNo: 1,
                enquiryLineId: e.lines[0]!.id,
                description: `Trim set for ${client.name}`,
                qty: new Prisma.Decimal(4),
                uom: 'EA',
                rate: new Prisma.Decimal('1250'),
                amount: new Prisma.Decimal('5000'),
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
      for (const sql of [
        `DELETE FROM ops.supplier_po_line WHERE "supplierPoId" IN (SELECT id FROM ops.supplier_po WHERE "orderId" = $1::uuid)`,
        `DELETE FROM ops.supplier_po WHERE "orderId" = $1::uuid`,
        `DELETE FROM ops.order_line WHERE "orderId" = $1::uuid`,
        `DELETE FROM ops."order" WHERE id = $1::uuid`,
      ])
        await t.$executeRawUnsafe(sql, ids.order)
      for (const sql of [
        `UPDATE ops.enquiry_line SET "selectedQuoteLineId" = NULL WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.supplier_quote_line WHERE "quoteId" IN (SELECT id FROM ops.supplier_quote WHERE "enquiryId" = $1::uuid)`,
        `DELETE FROM ops.supplier_quote WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry_line WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry WHERE id = $1::uuid`,
      ])
        await t.$executeRawUnsafe(sql, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('drafts one PO per supplier quote at the offer’s price, once, and asks #28', async () => {
    const [po] = await draftSupplierPos(ids.order)
    expect(await draftSupplierPos(ids.order)).toEqual([po])
    const row = await opsDb.supplierPo.findUniqueOrThrow({
      where: { id: po! },
      select: {
        status: true,
        currency: true,
        total: true,
        holdUntilClientAdvance: true,
        lines: { select: { description: true, partNo: true, unitPrice: true } },
      },
    })
    expect(row).toMatchObject({ status: 'draft', currency: 'EUR', holdUntilClientAdvance: true })
    expect(Number(row.total)).toBe(3400)
    // The supplier's own description, never the enquiry's (which names the client).
    expect(row.lines[0]).toMatchObject({ description: 'Trim set 2 inch CL300', partNo: 'TS-2-300' })
    expect(requests).toEqual([
      expect.objectContaining({ actionKey: 'supplier_pos', subjectId: po }),
    ])
  })

  it('the PO and its cover carry no client identifier, and it is held until the advance', async () => {
    const po = (
      await opsDb.supplierPo.findFirstOrThrow({
        where: { orderId: ids.order },
        select: { id: true },
      })
    ).id
    const doc = await poDocument(po, { date: '2026-12-03' })
    expect(JSON.stringify(doc.data)).not.toContain(ids.clientName)
    expect(JSON.stringify(doc.data)).not.toContain('PO-TEST-28')
    const i = await poInputs(po)
    expect(i.held).toBe(true)
    expect(i.checks[0]).toMatchObject({ status: 'pass' })
  })

  it('only the Owner may be its approver, and the status moves only through the machine', async () => {
    const po = (
      await opsDb.supplierPo.findFirstOrThrow({
        where: { orderId: ids.order },
        select: { id: true },
      })
    ).id
    const helper = await opsDb.user.findFirst({ where: { role: 'helper' }, select: { id: true } })
    if (helper)
      await expect(
        opsDb.supplierPo.updateMany({
          where: { id: po },
          data: { approvedById: helper.id, approvedAt: new Date() },
        })
      ).rejects.toThrow(/only the active owner/)
    await opsDb.$transaction((tx) =>
      changeSupplierPoStatus(tx, {
        poId: po,
        to: 'awaiting_approval',
        actor: { kind: 'assistant' },
      })
    )
    await expect(
      opsDb.$transaction((tx) =>
        changeSupplierPoStatus(tx, { poId: po, to: 'approved', actor: { kind: 'assistant' } })
      )
    ).rejects.toThrow(/Only the Owner approves/)
  })
})
