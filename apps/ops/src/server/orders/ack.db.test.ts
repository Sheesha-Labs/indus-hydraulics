import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * #26 on the local database (S24-T02): the OA prints the client PO and our quotation; the PI's advance is the
 * order total × the advance percentage computed in code (USD 229,698.00 × 30% = USD 68,909.40); the card is
 * blocked while an Owner decision is open on the PO check; a term changed for the order is logged and printed;
 * once the acknowledgement has left, the order moves to Advance and the reminders are asked for.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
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

const { ackInputs, onOrderAckSettled } = await import('./ack')
const { orderDocument, orderTerms } = await import('./documents')
const { changeOrderTerm } = await import('./terms')
const { approveBundle } = await import('./bundle')
const { getOrderReview } = await import('../../data/order-review')

describe.skipIf(!DB_URL)('order acknowledgement (#26) · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', quotation: '', order: '', check: '' }
  let owner = { id: '', name: '' }

  beforeAll(async () => {
    const u = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true, name: true },
    })
    owner = u
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2099-2${stamp}`,
          title: 'Order acknowledgement fixture',
          clientId: client.id,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'won',
        },
        select: { id: true },
      })
    ).id
    ids.quotation = (
      await opsDb.quotation.create({
        data: {
          enquiryId: ids.enquiry,
          clientId: client.id,
          number: `INDUS/Q3${stamp}`,
          currency: 'USD',
          vatTreatment: 'export_zero_rated',
          status: 'won',
          terms: {
            create: [
              {
                category: 'payment',
                text: '30% ADVANCE, BALANCE 30 DAYS FROM DELIVERY',
                position: 1,
              },
              { category: 'delivery', text: 'DAP JEBEL ALI', position: 2 },
            ],
          },
        },
        select: { id: true },
      })
    ).id
    ids.order = (
      await opsDb.order.create({
        data: {
          ref: `SO-8${stamp}`,
          enquiryId: ids.enquiry,
          quotationId: ids.quotation,
          clientId: client.id,
          clientPoNumber: 'PO-TEST-26',
          currency: 'USD',
          orderValue: new Prisma.Decimal('229698'),
          total: new Prisma.Decimal('229698'),
          advancePct: new Prisma.Decimal('30'),
          lines: {
            create: [
              {
                lineNo: 1,
                description: 'Trim set 2 inch',
                qty: new Prisma.Decimal(2),
                uom: 'EA',
                rate: new Prisma.Decimal('114849'),
                amount: new Prisma.Decimal('229698'),
              },
            ],
          },
        },
        select: { id: true },
      })
    ).id
    ids.check = (
      await opsDb.poCheck.create({
        data: {
          enquiryId: ids.enquiry,
          quotationId: ids.quotation,
          orderId: ids.order,
          status: 'order_created',
          items: { create: [{ field: 'payment_terms', decision: 'owner_decision' }] },
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      for (const sql of [
        `DELETE FROM ops.po_check_item WHERE "poCheckId" = $1::uuid`,
        `DELETE FROM ops.po_check WHERE id = $1::uuid`,
      ])
        await t.$executeRawUnsafe(sql, ids.check)
      for (const sql of [
        `DELETE FROM ops.order_line WHERE "orderId" = $1::uuid`,
        `DELETE FROM ops.client_invoice WHERE "orderId" = $1::uuid`,
        `DELETE FROM ops.document WHERE "orderId" = $1::uuid`,
        `DELETE FROM ops."order" WHERE id = $1::uuid`,
      ])
        await t.$executeRawUnsafe(sql, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.quotation_term WHERE "quotationId" = $1::uuid`,
        ids.quotation
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.quotation WHERE id = $1::uuid`, ids.quotation)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('builds the OA with the client PO and our quotation, and the PI with the advance computed in code', async () => {
    const oa = await orderDocument(ids.order, 'oa', { date: '2026-12-03' })
    expect(oa.data.kind).toBe('oa')
    expect(oa.data.meta).toEqual(
      expect.arrayContaining([
        { label: 'Your order', value: 'PO-TEST-26' },
        { label: 'Our quotation', value: `INDUS/Q3${stamp}` },
      ])
    )
    const pi = await orderDocument(ids.order, 'pi', { date: '2026-12-03' })
    const json = JSON.stringify(pi.data)
    expect(json).toContain('68,909.40')
    expect(json).not.toMatch(/supplier/i)
  })

  it('is blocked while an Owner decision is open on the PO check', async () => {
    const i = await ackInputs(ids.order)
    expect(i.advance).toBe('68909.40')
    expect(i.blocks[0]).toBe('Waiting on your decision about payment terms on the PO check.')
    await opsDb.poCheckItem.updateMany({
      where: { poCheckId: ids.check },
      data: { decision: 'accept' },
    })
    const again = await ackInputs(ids.order)
    expect(again.blocks.some((b) => b.startsWith('Waiting on your decision'))).toBe(false)
  })

  it('logs a term changed for this order, without touching the quotation', async () => {
    const before = await orderTerms(ids.order)
    expect(before.map((t) => t.category)).toEqual(['payment', 'delivery'])
    await changeOrderTerm(owner, {
      orderId: ids.order,
      category: 'delivery',
      text: 'DAP JEBEL ALI · PART SHIPMENT ALLOWED',
      reason: 'Agreed on the call with the buyer',
    })
    const after = await orderTerms(ids.order)
    expect(after[1]).toMatchObject({
      text: 'DAP JEBEL ALI · PART SHIPMENT ALLOWED',
      source: 'order',
      reason: 'Agreed on the call with the buyer',
    })
    const q = await opsDb.quotationTerm.findFirstOrThrow({
      where: { quotationId: ids.quotation, category: 'delivery' },
    })
    expect(q.text).toBe('DAP JEBEL ALI')
    await expect(
      changeOrderTerm(owner, {
        orderId: ids.order,
        category: 'delivery',
        text: 'x',
        reason: 'because',
      })
    ).rejects.toThrow(/Write the term/)
  })

  it('the won bundle: a Helper cannot approve it; with nothing waiting there is nothing to approve', async () => {
    const helper = {
      id: owner.id,
      initials: 'AB',
      role: 'helper' as const,
      canSendSupplierMail: true,
      canSeeMargins: false,
    }
    await expect(approveBundle(ids.order, helper)).rejects.toThrow(/Only the Owner/)
    const r = await approveBundle(ids.order, { ...helper, role: 'owner' as const })
    expect(r).toEqual({ approved: 0, skipped: 0, errors: [] })
    const v = await getOrderReview(
      `SO-8${stamp}`,
      { id: owner.id, role: 'owner', canSeeMargins: true },
      null
    )
    expect(v).toMatchObject({ tabs: [], card: null, remaining: 0 })
  })

  it('once sent, moves the order to Advance and asks for the reminders', async () => {
    await opsDb.order.update({
      where: { id: ids.order },
      data: { advanceAmount: new Prisma.Decimal('68909.40') },
    })
    const action = (await opsDb.assistantAction.findFirstOrThrow({ select: { id: true } })).id
    const events = await opsDb.$transaction((tx) =>
      onOrderAckSettled(
        tx,
        {
          outboundId: crypto.randomUUID(),
          status: 'sent',
          subjectId: ids.order,
          sentAt: new Date(),
        },
        action
      )
    )
    expect(events.map((e) => e.name)).toEqual(['ops/order.advance.requested'])
    const o = await opsDb.order.findUniqueOrThrow({
      where: { id: ids.order },
      select: { stage: true },
    })
    expect(o.stage).toBe('advance')
  })
})
