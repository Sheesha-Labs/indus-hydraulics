import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 45 on the local database (S26-T02): tracking moves the shipment and the order to shipped; delivery is refused
 * without the signed copy; with remarks makes one claim task; a partial delivery creates the balance shipment with
 * the short quantities; the order is delivered only when every open shipment is.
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
vi.mock('../assistant/request', () => ({ requestAction: async () => 'id' }))

const delivery = await import('./delivery')

describe.skipIf(!DB_URL)('delivery · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', a: '', b: '', l1: '', l2: '', pod: '', ref: `SO-1${stamp}` }
  let owner = { id: '', role: 'owner' as const }

  beforeAll(async () => {
    const o = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    owner = { id: o.id, role: 'owner' }
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2098-4${stamp}`,
          title: 'Delivery fixture',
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
        clientPoNumber: 'PO-DLV',
        currency: 'AED',
        orderValue: new Prisma.Decimal(9000),
        total: new Prisma.Decimal(9000),
        stage: 'freight',
        requiredDeliveryDate: new Date('2027-01-20T00:00:00Z'),
        lines: {
          create: [
            {
              lineNo: 1,
              description: 'Ball valve',
              qty: new Prisma.Decimal(4),
              uom: 'pcs',
              rate: new Prisma.Decimal(1000),
              amount: new Prisma.Decimal(4000),
            },
            {
              lineNo: 2,
              description: 'Gate valve',
              qty: new Prisma.Decimal(5),
              uom: 'pcs',
              rate: new Prisma.Decimal(1000),
              amount: new Prisma.Decimal(5000),
            },
          ],
        },
      },
      select: { id: true, lines: { orderBy: { lineNo: 'asc' }, select: { id: true } } },
    })
    ids.order = order.id
    ids.l1 = order.lines[0]!.id
    ids.l2 = order.lines[1]!.id
    ids.a = (
      await opsDb.shipment.create({
        data: {
          orderId: ids.order,
          label: 'A',
          seq: 1,
          status: 'booked',
          lines: { create: [{ orderLineId: ids.l1, qty: new Prisma.Decimal(4) }] },
        },
        select: { id: true },
      })
    ).id
    ids.b = (
      await opsDb.shipment.create({
        data: {
          orderId: ids.order,
          label: 'B',
          seq: 2,
          status: 'booked',
          lines: { create: [{ orderLineId: ids.l2, qty: new Prisma.Decimal(5) }] },
        },
        select: { id: true },
      })
    ).id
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
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.task WHERE "enquiryId" = $1::uuid`, ids.enquiry)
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

  const stage = async () =>
    (await opsDb.order.findUniqueOrThrow({ where: { id: ids.order } })).stage

  it('tracking moves shipments; the order ships when every open shipment is collected', async () => {
    await delivery.recordTrackingEvent(owner, {
      shipmentId: ids.a,
      at: '2026-12-10T09:00',
      kind: 'collected',
      location: null,
      text: null,
      clientVisible: false,
    })
    expect(await stage()).toBe('freight')
    await delivery.recordTrackingEvent(owner, {
      shipmentId: ids.b,
      at: '2026-12-11T09:00',
      kind: 'departed',
      location: 'Origin',
      text: null,
      clientVisible: false,
    })
    expect(await stage()).toBe('shipped')
    expect((await opsDb.shipment.findUniqueOrThrow({ where: { id: ids.b } })).status).toBe(
      'in_transit'
    )
  })

  it('no signed copy, no delivery; with remarks one task; partial a balance shipment; then delivered', async () => {
    await expect(
      delivery.recordDeliveryCondition(owner, {
        shipmentId: ids.a,
        condition: 'accepted_in_full',
        remarks: [],
      })
    ).rejects.toThrow(/signed copy/)
    await opsDb.shipment.updateMany({
      where: { id: { in: [ids.a, ids.b] } },
      data: { podDocumentId: ids.pod, podSignedAt: new Date('2027-01-15T10:00:00Z') },
    })
    await delivery.recordDeliveryCondition(owner, {
      shipmentId: ids.a,
      condition: 'accepted_with_remarks',
      remarks: [{ orderLineId: ids.l1, kind: 'damage', qty: 1, note: 'Dented flange' }],
    })
    expect(
      await opsDb.task.count({ where: { subjectId: ids.a, title: { startsWith: 'Open a claim' } } })
    ).toBe(1)
    expect(await stage()).toBe('shipped')
    const { balanceShipmentId } = await delivery.recordDeliveryCondition(owner, {
      shipmentId: ids.b,
      condition: 'partial',
      remarks: [{ orderLineId: ids.l2, kind: 'shortage', qty: 2, note: 'Two short' }],
    })
    const bal = await opsDb.shipment.findUniqueOrThrow({
      where: { id: balanceShipmentId! },
      include: { lines: true },
    })
    expect([bal.label, bal.status, bal.lines.map((l) => Number(l.qty))]).toEqual([
      'C',
      'planned',
      [2],
    ])
    expect(await stage()).toBe('shipped')
    await opsDb.shipment.update({ where: { id: bal.id }, data: { status: 'cancelled' } })
    await delivery.recordTrackingEvent(owner, {
      shipmentId: ids.a,
      at: '2027-01-15T11:00',
      kind: 'note',
      location: null,
      text: 'resync',
      clientVisible: false,
    })
    expect(await stage()).toBe('delivered')
  })
})
