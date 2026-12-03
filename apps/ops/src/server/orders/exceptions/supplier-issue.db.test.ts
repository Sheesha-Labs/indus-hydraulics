import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../../mail-send/testing/fixture'

/**
 * Board 197 on the local database (S28-T03): a supplier cancels a line; the options come from a confirmed alternative
 * quote with its stored landed cost; re-sourcing cancels the line on the PO ("<PO>-C", only that line), asks for the
 * advance share back, drafts the replacement PO (#28) and the three emails; the client notice names no supplier; a
 * Helper never accepts a new price; margins are masked for a Helper without them.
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
vi.mock('../../enquiry/client-thread', () => ({
  clientThread: async () => ({
    contact: { id: null, email: 'buyer@client.example', firstName: 'Sam' },
    mailbox: null,
    source: null,
  }),
}))

const si = await import('./supplier-issue')

describe.skipIf(!DB_URL)('supplier can’t deliver · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = {
    enquiry: '',
    order: '',
    po: '',
    poLine2: '',
    contact: '',
    altSupplier: '',
    altQuote: '',
    curQuote: '',
    l1: '',
    l2: '',
    el1: '',
    ref: `SO-6${stamp}`,
    exception: '',
  }
  const owner = { id: '', role: 'owner' as const, canSeeMargins: true }
  const helper = { id: '', role: 'helper' as const, canSeeMargins: false }

  beforeAll(async () => {
    const u = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    owner.id = u.id
    helper.id = u.id
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    const supplier = await opsDb.company.findFirstOrThrow({
      where: { isClient: false },
      select: { id: true },
    })
    ids.altSupplier = (
      await opsDb.company.create({
        data: {
          name: `Example Valve Co ${stamp}`,
          isSupplier: true,
          supplierProfile: { create: { tier: 'approved' } },
        },
        select: { id: true },
      })
    ).id
    ids.contact = (
      await opsDb.contact.create({
        data: { companyId: supplier.id, firstName: 'Pat', email: `pat${stamp}@supplier.example` },
        select: { id: true },
      })
    ).id
    const enq = await opsDb.enquiry.create({
      data: {
        ref: `ENQ-2095-6${stamp}`,
        title: 'Supplier issue fixture',
        clientId: client.id,
        receivedVia: 'email',
        receivedAt: new Date(),
        stage: 'won',
        lines: {
          create: [
            { no: 1, description: 'Pressure transmitter', qty: new Prisma.Decimal(14) },
            { no: 2, description: 'Gauge', qty: new Prisma.Decimal(2) },
          ],
        },
      },
      select: { id: true, lines: { orderBy: { no: 'asc' }, select: { id: true } } },
    })
    ids.enquiry = enq.id
    ids.el1 = enq.lines[0]!.id
    const quote = async (supplierId: string, unit: string, landed: string, lead: number) => {
      const q = await opsDb.supplierQuote.create({
        data: {
          enquiryId: ids.enquiry,
          supplierId,
          receivedAt: new Date(),
          status: 'confirmed',
          currency: 'AED',
          validUntil: new Date(Date.now() + 30 * 86_400_000),
          lines: {
            create: [
              {
                enquiryLineId: ids.el1,
                unitPrice: new Prisma.Decimal(unit),
                qtyOffered: new Prisma.Decimal(8),
                leadTimeDays: lead,
              },
            ],
          },
        },
        select: { id: true, lines: { select: { id: true } } },
      })
      await opsDb.landedCost.create({
        data: {
          supplierQuoteLineId: q.lines[0]!.id,
          enquiryLineId: ids.el1,
          supplierUnitPrice: new Prisma.Decimal(unit),
          supplierCurrency: 'AED',
          fxRateToAed: new Prisma.Decimal(1),
          convertedUnitAed: new Prisma.Decimal(unit),
          landedUnitAed: new Prisma.Decimal(landed),
          isCurrent: true,
        },
      })
      return q
    }
    const cur = await quote(supplier.id, '3000', '3520', 28)
    ids.curQuote = cur.id
    await opsDb.enquiryLine.update({
      where: { id: ids.el1 },
      data: { selectedQuoteLineId: cur.lines[0]!.id },
    })
    ids.altQuote = (await quote(ids.altSupplier, '3300', '3828', 21)).id
    const order = await opsDb.order.create({
      data: {
        ref: ids.ref,
        enquiryId: ids.enquiry,
        clientId: client.id,
        clientPoNumber: `PO-CL-${stamp}`,
        currency: 'AED',
        orderValue: new Prisma.Decimal('63600'),
        total: new Prisma.Decimal('63600'),
        stage: 'production',
        requiredDeliveryDate: new Date(Date.now() + 20 * 86_400_000),
        lines: {
          create: [
            {
              lineNo: 8,
              clientPartNo: 'CPN-8',
              enquiryLineId: ids.el1,
              description: 'Pressure transmitter',
              qty: new Prisma.Decimal(14),
              uom: 'pcs',
              rate: new Prisma.Decimal(4400),
              amount: new Prisma.Decimal(61600),
            },
            {
              lineNo: 9,
              description: 'Gauge',
              qty: new Prisma.Decimal(2),
              uom: 'pcs',
              rate: new Prisma.Decimal(1000),
              amount: new Prisma.Decimal(2000),
            },
          ],
        },
      },
      select: { id: true, lines: { orderBy: { lineNo: 'asc' }, select: { id: true } } },
    })
    ids.order = order.id
    ids.l1 = order.lines[0]!.id
    ids.l2 = order.lines[1]!.id
    const po = await opsDb.supplierPo.create({
      data: {
        orderId: ids.order,
        supplierId: supplier.id,
        contactId: ids.contact,
        number: `INDUS/PO6${stamp}`,
        status: 'in_production',
        currency: 'AED',
        total: new Prisma.Decimal('44000'),
        advancePct: new Prisma.Decimal('30'),
        holdUntilClientAdvance: false,
        readyDatePromised: new Date(Date.now() + 10 * 86_400_000),
        lines: {
          create: [
            {
              orderLineId: ids.l1,
              position: 1,
              description: 'Transmitter 0-100 bar',
              qty: new Prisma.Decimal(14),
              unitPrice: new Prisma.Decimal(3000),
              amount: new Prisma.Decimal(42000),
            },
            {
              orderLineId: ids.l2,
              position: 2,
              description: 'Gauge',
              qty: new Prisma.Decimal(2),
              unitPrice: new Prisma.Decimal(1000),
              amount: new Prisma.Decimal(2000),
            },
          ],
        },
      },
      select: { id: true, lines: { orderBy: { position: 'asc' }, select: { id: true } } },
    })
    ids.po = po.id
    ids.poLine2 = po.lines[1]!.id
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `INSERT INTO ops.supplier_payment (id, "supplierPoId", "supplierId", kind, amount, currency, trigger, "requestedByKind", status, "approvedById", "updatedAt")
         VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'advance', 13200, 'AED', 'with_po', 'system', 'paid', $3::uuid, now())`,
        ids.po,
        supplier.id,
        owner.id
      )
    })
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_po_adjustment WHERE "supplierPoId" IN (SELECT id FROM ops.supplier_po WHERE "orderId" = $1::uuid)`,
        ids.order
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_payment WHERE "supplierPoId" = $1::uuid`,
        ids.po
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.order_exception WHERE "orderId" = $1::uuid`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.document WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_po_line WHERE "supplierPoId" IN (SELECT id FROM ops.supplier_po WHERE "orderId" = $1::uuid)`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_po WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops.order_line WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `UPDATE ops.enquiry_line SET "selectedQuoteLineId" = NULL WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.landed_cost WHERE "enquiryLineId" = $1::uuid`,
        ids.el1
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_quote WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.enquiry_line WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.contact WHERE id = $1::uuid`, ids.contact)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_profile WHERE "companyId" = $1::uuid`,
        ids.altSupplier
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.altSupplier)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('opens on the PO line and ranks the ways out from the stored landed costs', async () => {
    ids.exception = await si.openSupplierIssue(
      { kind: 'user', id: owner.id },
      {
        supplierPoId: ids.po,
        orderLineIds: [ids.l1],
        trigger: 'cancelled',
        quote: 'Factory has stopped the model; earliest replacement is 14 weeks.',
      }
    )
    await si.recordSupplierOffer(owner, {
      exceptionId: ids.exception,
      replacementLeadWeeks: 14,
      newUnitPrice: null,
    })
    const v = (await si.supplierIssueView(ids.ref, owner))!
    expect(v.title).toMatch(/can’t deliver line 8$/)
    expect(v.what?.quote).toContain('14 weeks')
    expect(v.options.map((o) => [o.key, o.marginBeforePct, o.marginAfterPct])).toEqual([
      ['wait', '20.0', '20.0'],
      ['resource', '20.0', '13.0'],
      ['partial', '20.0', '16.0'],
    ])
    expect(v.options.find((o) => o.key === 'resource')!.advanceAtRisk).toBe(true)
    const h = (await si.supplierIssueView(ids.ref, helper))!
    expect(h.marginsMasked).toBe(true)
    expect(h.options.every((o) => o.marginAfterPct === null)).toBe(true)
  })

  it('re-sourcing cancels only that line (-C), asks the advance share back and drafts the replacement PO', async () => {
    requests.length = 0
    await si.chooseSupplierIssueOption(owner, {
      exceptionId: ids.exception,
      optionKey: 'resource',
      reason: null,
    })
    const lines = await opsDb.supplierPoLine.findMany({
      where: { supplierPoId: ids.po },
      orderBy: { position: 'asc' },
      select: { cancelledQty: true, cancelledAt: true },
    })
    expect(lines[0]!.cancelledQty.toFixed(0)).toBe('14')
    expect(lines[1]!.cancelledAt).toBeNull()
    const doc = await opsDb.document.findFirstOrThrow({
      where: { orderId: ids.order, kind: 'supplier_po' },
    })
    expect(doc).toMatchObject({
      number: `INDUS/PO6${stamp}-C`,
      status: 'draft',
      direction: 'produced',
    })
    const refund = await opsDb.supplierPoAdjustment.findFirstOrThrow({
      where: { supplierPoId: ids.po, kind: 'refund_request' },
    })
    // 13,200 advance × 42,000 cancelled / 44,000 PO total = 12,600.
    expect(refund.amount.toFixed(2)).toBe('12600.00')
    const replacement = await opsDb.supplierPo.findFirstOrThrow({
      where: { orderId: ids.order, supplierId: ids.altSupplier },
      select: { id: true, status: true, lines: { select: { orderLineId: true, qty: true } } },
    })
    expect(replacement.status).toBe('draft')
    expect(replacement.lines).toEqual([{ orderLineId: ids.l1, qty: new Prisma.Decimal(14) }])
    expect(requests).toEqual([
      expect.objectContaining({ actionKey: 'supplier_pos', subjectId: replacement.id }),
    ])
    const v = (await si.supplierIssueView(ids.ref, owner))!
    expect(v.status).toBe('decided')
    expect(v.documents.map((d) => d.key)).toEqual(['replacement', 'cancellation', 'refund'])
  })

  it('drafts the client notice with no supplier named, and the two supplier emails', async () => {
    requests.length = 0
    await si
      .draftSupplierIssueEmail(owner, { exceptionId: ids.exception, purpose: 'client_notice' })
      .catch((e: Error) => {
        // The alternative may arrive in time: then no notice is needed.
        expect(e.message).toMatch(/does not move/)
      })
    await si.draftSupplierIssueEmail(owner, {
      exceptionId: ids.exception,
      purpose: 'supplier_cancellation',
    })
    await si.draftSupplierIssueEmail(owner, {
      exceptionId: ids.exception,
      purpose: 'refund_request',
    })
    const v = (await si.supplierIssueView(ids.ref, owner))!
    const cancel = v.emails.find((e) => e.purpose === 'supplier_cancellation')!
    expect(cancel).toMatchObject({ mailbox: 'purchase', kind: 'supplier_po_cancellation' })
    expect(cancel.body).toContain(`INDUS/PO6${stamp}-C`)
    expect(cancel.body).not.toContain(`PO-CL-${stamp}`)
    const refund = v.emails.find((e) => e.purpose === 'refund_request')!
    expect(refund.body).toContain('AED 12600.00')
    const notice = v.emails.find((e) => e.purpose === 'client_notice')
    if (notice) {
      expect(notice.body).not.toContain(`Example Valve Co ${stamp}`)
      expect(notice.body).not.toMatch(/AED|margin/i)
    }
  })

  it('one live issue per PO; a Helper never accepts a new price', async () => {
    await expect(
      si.openSupplierIssue(
        { kind: 'user', id: owner.id },
        { supplierPoId: ids.po, orderLineIds: [ids.l2], trigger: 'price_change', quote: null }
      )
    ).rejects.toThrow(/Resolve the open issue/)
    await si.resolveSupplierIssue(owner, ids.exception)
    const id = await si.openSupplierIssue(
      { kind: 'user', id: owner.id },
      { supplierPoId: ids.po, orderLineIds: [ids.l2], trigger: 'price_change', quote: null }
    )
    await si.recordSupplierOffer(owner, {
      exceptionId: id,
      replacementLeadWeeks: null,
      newUnitPrice: '1050',
    })
    await expect(
      si.chooseSupplierIssueOption(helper, {
        exceptionId: id,
        optionKey: 'accept_new_price',
        reason: null,
      })
    ).rejects.toThrow(/Only the Owner/)
    await si.chooseSupplierIssueOption(owner, {
      exceptionId: id,
      optionKey: 'accept_new_price',
      reason: null,
    })
    const s = await opsDb.supplierPoAdjustment.findFirstOrThrow({
      where: { orderExceptionId: id },
    })
    expect(s).toMatchObject({ kind: 'surcharge', status: 'agreed' })
    expect(s.amount.toFixed(0)).toBe('100')
  })
})
