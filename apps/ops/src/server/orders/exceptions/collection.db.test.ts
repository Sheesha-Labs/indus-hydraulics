import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../../mail-send/testing/fixture'

/**
 * Board 195 on the local database (S28-T01): an EXW order opens one collection exception; the receiving check finds a
 * short line; the carrier is recorded; the ready email is drafted (order_exception_email, sales@, no supplier name);
 * the collection waits for the signed copy, then delivers the shipment and resolves the exception.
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

const col = await import('./collection')

describe.skipIf(!DB_URL)('ex-Dubai collection · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', l1: '', l2: '', pod: '', ref: `SO-8${stamp}` }
  const by = { id: '' }

  beforeAll(async () => {
    by.id = (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2097-8${stamp}`,
          title: 'Collection fixture',
          clientId: client.id,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'won',
        },
        select: { id: true },
      })
    ).id
    const o = await opsDb.order.create({
      data: {
        ref: ids.ref,
        enquiryId: ids.enquiry,
        clientId: client.id,
        clientPoNumber: 'PO-EXW',
        currency: 'AED',
        orderValue: new Prisma.Decimal(5000),
        total: new Prisma.Decimal(5000),
        stage: 'freight',
        incoterm: 'EXW',
        deliveryPoint: 'Warehouse, Dubai',
        lines: {
          create: [
            {
              lineNo: 1,
              description: 'Ball valve',
              qty: new Prisma.Decimal(4),
              uom: 'pcs',
              rate: new Prisma.Decimal(500),
              amount: new Prisma.Decimal(2000),
            },
            {
              lineNo: 2,
              description: 'Gate valve',
              qty: new Prisma.Decimal(3),
              uom: 'pcs',
              rate: new Prisma.Decimal(1000),
              amount: new Prisma.Decimal(3000),
            },
          ],
        },
      },
      select: { id: true, lines: { orderBy: { lineNo: 'asc' }, select: { id: true } } },
    })
    ids.order = o.id
    ids.l1 = o.lines[0]!.id
    ids.l2 = o.lines[1]!.id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.order_exception WHERE "orderId" = $1::uuid`,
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

  it('opens once, finds the short line, books the carrier, drafts the ready email', async () => {
    const id = await col.openCollection(by, ids.ref)
    expect(await col.openCollection(by, ids.ref)).toBe(id)
    const v0 = (await col.collectionView(ids.ref))!
    expect(v0).toMatchObject({ exceptionId: id, isCollection: true })
    const s = v0.shipment!.id
    expect(
      await col.recordReceivingCheck(by, {
        shipmentId: s,
        rows: [
          { orderLineId: ids.l1, countedQty: 4 },
          { orderLineId: ids.l2, countedQty: 2 },
        ],
      })
    ).toEqual({ short: 1 })
    expect((await col.collectionView(ids.ref))!.receiving.map((r) => r.short)).toEqual([null, '1'])
    await col.recordCarrierBooking(by, {
      shipmentId: s,
      carrierName: 'Sample Haulage',
      driverName: 'Driver One',
      driverPhone: null,
      vehicleNo: 'DXB 12345',
      collectionWindow: '10 Dec 09:00–12:00',
    })
    expect((await opsDb.shipment.findUniqueOrThrow({ where: { id: s } })).status).toBe(
      'ready_for_collection'
    )
    requests.length = 0
    await col.draftReadyForCollection(by, id)
    expect(requests.map((r) => r.actionKey)).toEqual(['order_exception_email'])
    const e = await opsDb.orderException.findUniqueOrThrow({ where: { id } })
    const email = (e.effects as { emails: Array<{ to: string[]; body: string; mailbox: string }> })
      .emails[0]!
    expect([email.mailbox, email.to]).toEqual(['sales', ['buyer@client.example']])
    expect(email.body).toMatch(/10 Dec 09:00–12:00/)
  })

  it('the collection waits for the signed copy, then delivers and resolves', async () => {
    const s = (await col.collectionView(ids.ref))!.shipment!.id
    await expect(
      col.recordCollection(by, { shipmentId: s, collectedAt: '2026-12-10T10:30' })
    ).rejects.toThrow(/signed collection copy/)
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
    await su.shipment.update({ where: { id: s }, data: { podDocumentId: ids.pod } })
    await col.recordCollection(by, { shipmentId: s, collectedAt: '2026-12-10T10:30' })
    const sh = await opsDb.shipment.findUniqueOrThrow({ where: { id: s } })
    expect([sh.status, sh.deliveryCondition]).toEqual(['partially_delivered', 'partial'])
    expect(
      (await opsDb.orderException.findFirstOrThrow({ where: { orderId: ids.order } })).status
    ).toBe('resolved')
  })
})
