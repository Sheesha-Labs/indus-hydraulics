import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/** S26-T04 on the local database: a Zoho bill naming our PO becomes its supplier invoice and the order's supplier cost, once. */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))

const { bookBill } = await import('./bills')

describe.skipIf(!DB_URL)('Zoho bills · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', po: '', supplier: '', number: `INDUS/PO4${stamp}` }

  beforeAll(async () => {
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    ids.supplier = (
      await su.company.create({
        data: { name: `Example Fittings Co ${stamp}`, isSupplier: true },
        select: { id: true },
      })
    ).id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2093-1${stamp}`,
          title: 'Bills fixture',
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
          ref: `SO-4${stamp}`,
          enquiryId: ids.enquiry,
          clientId: client.id,
          clientPoNumber: 'PO-B',
          currency: 'AED',
          orderValue: new Prisma.Decimal(100),
          total: new Prisma.Decimal(100),
          stage: 'delivered',
        },
        select: { id: true },
      })
    ).id
    ids.po = (
      await opsDb.supplierPo.create({
        data: {
          orderId: ids.order,
          supplierId: ids.supplier,
          number: ids.number,
          status: 'delivered',
          currency: 'AED',
          total: new Prisma.Decimal('80'),
          holdUntilClientAdvance: false,
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.order_cost WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_invoice WHERE "supplierPoId" = $1::uuid`,
        ids.po
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_po WHERE id = $1::uuid`, ids.po)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.supplier)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('books a bill naming our PO once, and leaves one naming none', async () => {
    const bill = {
      bill_id: `zb-${stamp}`,
      bill_number: 'SI-77',
      reference_number: `Your ${ids.number}`,
      date: '2026-12-01',
      total: 80,
      currency_code: 'AED',
    }
    expect(await bookBill(bill)).toBe('booked')
    expect(await bookBill(bill)).toBe('known')
    expect(
      await bookBill({ bill_id: `zb-x-${stamp}`, reference_number: 'no po here', total: 5 })
    ).toBe('unmatched')
    const inv = await opsDb.supplierInvoice.findFirstOrThrow({ where: { supplierPoId: ids.po } })
    expect(inv).toMatchObject({ number: 'SI-77', status: 'received', zohoBillId: `zb-${stamp}` })
    const cost = await opsDb.orderCost.findFirstOrThrow({ where: { orderId: ids.order } })
    expect([cost.kind, cost.actualAed?.toFixed(2)]).toEqual(['supplier', '80.00'])
  })
})
