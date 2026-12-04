import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 73 on the local database (S26-T04): estimate against actual from the order's estimate and booked costs; a
 * Helper without margins gets no figure; the Owner closes only a paid order with every cost booked, which makes the
 * margin final and the order closed.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const profit = await import('./profit')

describe.skipIf(!DB_URL)('order profit · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', invoice: '', ref: `SO-7${stamp}` }
  const base = {
    email: 'x@example.com',
    name: 'Test',
    initials: 'T',
    canSendSupplierMail: true,
    canEditChaserRules: false,
  }
  const owner = { ...base, id: '', role: 'owner' as const, canSeeMargins: true }
  const helper = { ...base, id: '', role: 'helper' as const, canSeeMargins: false }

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
          ref: `ENQ-2098-2${stamp}`,
          title: 'Profit fixture',
          clientId: client.id,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'won',
        },
        select: { id: true },
      })
    ).id
    ids.order = (
      await opsDb.order.create({
        data: {
          ref: ids.ref,
          enquiryId: ids.enquiry,
          clientId: client.id,
          clientPoNumber: 'PO-PRF',
          currency: 'AED',
          orderValue: new Prisma.Decimal(100000),
          total: new Prisma.Decimal(105000),
          stage: 'paid',
          estimateAed: {
            revenue: '100000',
            supplier: '78000',
            freight: '4600',
            duty: '2000',
            marginPct: '15.4',
          },
        },
        select: { id: true },
      })
    ).id
    ids.invoice = (
      await su.clientInvoice.create({
        data: {
          kind: 'tax_invoice',
          orderId: ids.order,
          clientId: client.id,
          currency: 'AED',
          subtotal: 100000,
          vatAmount: 5000,
          total: 105000,
          amountDue: 105000,
          amountPaid: 50000,
          status: 'part_paid',
          dueAt: new Date('2027-03-11T00:00:00Z'),
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.client_invoice WHERE "orderId" = $1::uuid`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.order_cost WHERE "orderId" = $1::uuid`, ids.order)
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

  it('books costs, compares with the estimate, masks for a Helper, closes only when paid and booked', async () => {
    await profit.bookCost(owner, {
      orderRef: ids.ref,
      kind: 'supplier',
      amount: '78900',
      currency: 'AED',
      note: 'Supplier invoice',
    })
    await profit.bookCost(owner, {
      orderRef: ids.ref,
      kind: 'freight',
      amount: '6600',
      currency: 'AED',
      note: 'Forwarder invoice',
    })
    const v = (await profit.profitView(ids.ref, owner))!
    expect(v.profit?.marginPct).toMatchObject({
      estimate: '15.4',
      actual: '12.5',
      deltaPts: '-2.9',
    })
    expect(v.profit?.provisional).toBe(true)
    expect(v.carryPerDay).toBe('9.04')
    const h = (await profit.profitView(ids.ref, helper))!
    expect(h.masked).toBe(true)
    expect(h.profit).toBeNull()
    await expect(profit.closeOrderWhenPaid(helper, helper, ids.ref)).rejects.toThrow(/Only Krishan/)
    await expect(profit.closeOrderWhenPaid(owner, owner, ids.ref)).rejects.toThrow(
      /Not yet: duty booked, Client balance due 2027-03-11/
    )
    await profit.bookCost(owner, {
      orderRef: ids.ref,
      kind: 'duty',
      amount: '2000',
      currency: 'AED',
      note: 'Customs',
    })
    await su.clientInvoice.update({
      where: { id: ids.invoice },
      data: { amountPaid: 105000, status: 'paid' },
    })
    await profit.closeOrderWhenPaid(owner, owner, ids.ref)
    const o = await opsDb.order.findUniqueOrThrow({ where: { id: ids.order } })
    expect([o.stage, !!o.profitFinalAt]).toEqual(['closed', true])
    await expect(
      profit.bookCost(owner, {
        orderRef: ids.ref,
        kind: 'other',
        amount: '1',
        currency: 'AED',
        note: 'late',
      })
    ).rejects.toThrow(/final/)
  })
})
