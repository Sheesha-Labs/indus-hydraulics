import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 72 on the local database (S25-T05): a split plans A and B with the client's consent pending when the client
 * PO and the OA are silent; shipment A cannot be booked meanwhile; charging the client is the Owner's; Keep together
 * is refused after the merge-back date; a client's refusal keeps the order together.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const requests: Array<{ actionKey: string }> = []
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
  requestAction: async (r: { actionKey: string }) => {
    requests.push(r)
    return 'id'
  },
}))

const ship = await import('./shipments')
const freight = await import('./freight')

describe.skipIf(!DB_URL)('split shipment · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', l1: '', l2: '', fwd: '', quote: '', ref: `SO-3${stamp}` }
  let owner = { id: '', role: 'owner' as const }
  let helper = { id: '', role: 'helper' as const }

  beforeAll(async () => {
    const o = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    owner = { id: o.id, role: 'owner' }
    helper = { id: o.id, role: 'helper' }
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    ids.fwd = (
      await su.company.create({
        data: { name: `Sample Freight Co ${stamp}`, isForwarder: true },
        select: { id: true },
      })
    ).id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2098-6${stamp}`,
          title: 'Split fixture',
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
          clientPoNumber: 'PO-SPLIT',
          currency: 'AED',
          orderValue: new Prisma.Decimal('20000'),
          total: new Prisma.Decimal('20000'),
          stage: 'freight',
          requiredDeliveryDate: new Date('2027-03-01T00:00:00Z'),
          plannedFreightDays: 10,
          partialShipment: 'silent',
          lines: {
            create: [
              {
                lineNo: 1,
                description: 'Ball valve 2 in',
                qty: new Prisma.Decimal(4),
                uom: 'pcs',
                rate: new Prisma.Decimal(2500),
                amount: new Prisma.Decimal(10000),
                readyDate: new Date('2027-02-01T00:00:00Z'),
              },
              {
                lineNo: 2,
                description: 'Gate valve 4 in',
                qty: new Prisma.Decimal(2),
                uom: 'pcs',
                rate: new Prisma.Decimal(5000),
                amount: new Prisma.Decimal(10000),
                readyDate: new Date('2027-03-10T00:00:00Z'),
              },
            ],
          },
        },
        select: { id: true, lines: { orderBy: { lineNo: 'asc' }, select: { id: true } } },
      })
    ).id
    const lines = await opsDb.orderLine.findMany({
      where: { orderId: ids.order },
      orderBy: { lineNo: 'asc' },
      select: { id: true },
    })
    ids.l1 = lines[0]!.id
    ids.l2 = lines[1]!.id
    ids.quote = (
      await su.freightQuote.create({
        data: {
          orderId: ids.order,
          forwarderId: ids.fwd,
          mode: 'air_consolidation',
          transitDays: 7,
          amount: new Prisma.Decimal(900),
          currency: 'USD',
          amountUsd: new Prisma.Decimal(900),
          comparableUsd: new Prisma.Decimal(900),
          includes: {},
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.shipment WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.freight_quote WHERE "orderId" = $1::uuid`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.order_line WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.fwd)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('plans A and B with consent pending; A cannot be booked; charging the client is the Owner’s', async () => {
    const v = (await ship.splitView(ids.ref))!
    expect(v.allowed.verdict).toBe('needs_client_consent')
    expect(v.scenarios.split!.shipments.map((s) => [s.label, s.lineIds])).toEqual([
      ['A', [ids.l1]],
      ['B', [ids.l2]],
    ])
    expect(v.plan!.packingLists).toEqual(['PL-01', 'PL-02'])
    expect(await ship.proposeSplit(owner, ids.ref)).toBe(2)
    await expect(ship.proposeSplit(owner, ids.ref)).rejects.toThrow(/already proposed/)
    const planned = await opsDb.shipment.findMany({
      where: { orderId: ids.order },
      orderBy: { seq: 'asc' },
    })
    expect(
      planned.map((s) => [s.label, s.clientConsent, s.mergeBackUntil?.toISOString().slice(0, 10)])
    ).toEqual([
      ['A', 'pending', '2027-02-01'],
      ['B', 'pending', '2027-02-01'],
    ])
    await expect(
      freight.bookFreight(owner, { orderRef: ids.ref, quoteId: ids.quote, reason: null })
    ).rejects.toThrow(/not accepted the part shipment/)
    await expect(
      ship.setExtraFreightPolicy(helper, { shipmentId: planned[1]!.id, policy: 'charge_client' })
    ).rejects.toThrow(/Krishan/)
    await ship.setExtraFreightPolicy(owner, { shipmentId: planned[1]!.id, policy: 'charge_client' })
    await ship.assignLineToShipment(helper, { orderRef: ids.ref, orderLineId: ids.l2, label: 'A' })
    expect((await ship.splitView(ids.ref))!.lines.map((l) => l.shipment)).toEqual(['A', 'A'])
    await ship.assignLineToShipment(helper, { orderRef: ids.ref, orderLineId: ids.l2, label: 'B' })
    requests.length = 0
    await ship.sendSplitConsent(helper, ids.ref)
    expect(requests.map((r) => r.actionKey)).toEqual(['client_split_consent'])
  })

  it('Keep together is refused after the merge-back date; the client’s refusal keeps it together', async () => {
    await opsDb.shipment.updateMany({
      where: { orderId: ids.order },
      data: { mergeBackUntil: new Date('2026-01-01T00:00:00Z') },
    })
    await expect(ship.mergeShipments(helper, ids.ref)).rejects.toThrow(
      /merged back until 2026-01-01/
    )
    await ship.recordClientConsent(helper, {
      orderRef: ids.ref,
      consent: 'refused',
      sourceMessageId: null,
    })
    const left = await opsDb.shipment.findMany({
      where: { orderId: ids.order },
      include: { lines: true },
    })
    expect(left.map((s) => [s.label, s.clientConsent, s.lines.length])).toEqual([
      ['A', 'not_needed', 2],
    ])
    expect(await ship.consentPending(ids.order)).toBe(false)
  })
})
