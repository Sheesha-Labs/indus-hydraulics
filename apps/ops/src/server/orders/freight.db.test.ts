import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { normaliseFreightQuote } from '@indus/ops-core'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 43 on the local database (S25-T03, T04): one request per forwarder; a recorded quote is converted at the rate
 * of its date and made comparable; booking is refused while an inspection hold pauses freight, for an expired quote,
 * and below the 12% floor for anyone but the Owner with a reason; the booking's effect books shipment A.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const requests: Array<{ actionKey: string; subjectId: string; sourceVersion: string | number }> = []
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
  requestAction: async (r: {
    actionKey: string
    subjectId: string
    sourceVersion: string | number
  }) => {
    requests.push(r)
    return 'id'
  },
}))

const freight = await import('./freight')

describe.skipIf(!DB_URL)('freight quotes · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = {
    enquiry: '',
    order: '',
    po: '',
    fwd: '',
    contact: '',
    quote: '',
    ref: `SO-6${stamp}`,
  }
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
    const supplier = await opsDb.company.findFirstOrThrow({
      where: { isClient: false, isForwarder: false },
      select: { id: true },
    })
    ids.fwd = (
      await su.company.create({
        data: { name: `Example Forwarder Ltd ${stamp}`, isForwarder: true },
        select: { id: true },
      })
    ).id
    ids.contact = (
      await su.contact.create({
        data: {
          companyId: ids.fwd,
          name: 'Sam Example',
          email: `quotes${stamp}@forwarder.example`,
        },
        select: { id: true },
      })
    ).id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2098-7${stamp}`,
          title: 'Freight fixture',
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
          clientPoNumber: 'PO-FRT',
          currency: 'AED',
          orderValue: new Prisma.Decimal('100000'),
          total: new Prisma.Decimal('100000'),
          stage: 'freight',
          incoterm: 'DAP',
          deliveryPoint: 'Mussafah, Abu Dhabi',
          requiredDeliveryDate: new Date('2027-02-15T00:00:00Z'),
          estimateAed: {
            revenue: '100000',
            supplier: '80000',
            freight: '3672.5',
            duty: '0',
            inspection: '0',
            bank: '0',
            marginPct: '16.33',
          },
        },
        select: { id: true },
      })
    ).id
    ids.po = (
      await opsDb.supplierPo.create({
        data: {
          orderId: ids.order,
          supplierId: supplier.id,
          number: `INDUS/PO7${stamp}`,
          status: 'inspected',
          currency: 'EUR',
          total: new Prisma.Decimal('7000'),
          holdUntilClientAdvance: false,
          readyDatePromised: new Date('2027-01-10T00:00:00Z'),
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
      await t.$executeRawUnsafe(
        `DELETE FROM ops.freight_request WHERE "orderId" = $1::uuid`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_po WHERE id = $1::uuid`, ids.po)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid OR "subjectId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "subjectId" = $1::uuid`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(`DELETE FROM ops.contact WHERE id = $1::uuid`, ids.contact)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.fwd)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('asks each forwarder once and records a quote at the rate of its date', async () => {
    requests.length = 0
    expect(
      await freight.requestFreightQuotes(owner, { orderRef: ids.ref, forwarderIds: [ids.fwd] })
    ).toBe(1)
    expect(
      await freight.requestFreightQuotes(owner, { orderRef: ids.ref, forwarderIds: [ids.fwd] })
    ).toBe(1)
    expect(await opsDb.freightRequest.count({ where: { orderId: ids.order } })).toBe(1)
    expect(requests[0]).toMatchObject({ actionKey: 'request_freight_quotes', subjectId: ids.order })
    await opsDb.freightRequest.updateMany({
      where: { orderId: ids.order },
      data: { status: 'sent' },
    })

    ids.quote = await freight.captureFreightQuote(helper, {
      orderRef: ids.ref,
      forwarderId: ids.fwd,
      forwarderRef: 'Q-123',
      mode: 'sea_lcl',
      route: 'Genoa → Jebel Ali',
      transitDays: 24,
      etaDate: null,
      amount: '1000',
      currency: 'EUR',
      includes: {
        pickup: true,
        exportClearance: true,
        insurance: false,
        uaeCustoms: true,
        delivery: true,
      },
      validUntil: '2027-01-31',
      quoteDate: '2026-12-02',
    })
    const [eur, usd] = await Promise.all(
      ['EUR', 'USD'].map((c) =>
        opsDb.fxRate.findFirstOrThrow({
          where: { currency: c, rateDate: { lte: new Date('2026-12-02T00:00:00Z') } },
          orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
        })
      )
    )
    const want = normaliseFreightQuote({
      amount: '1000',
      currency: 'EUR',
      rate: { aedPerUnit: eur!.rateToAed.toFixed(10), quoteUnit: 1 },
      usdAedPerUnit: usd!.rateToAed.toFixed(10),
      includes: {
        insurance: true,
        pickup: true,
        exportClearance: true,
        uaeCustoms: true,
        delivery: true,
      },
      cargoValueUsd: null,
      insurancePct: '0.3',
    })
    const q = await opsDb.freightQuote.findUniqueOrThrow({ where: { id: ids.quote } })
    expect(q.amountUsd?.toFixed(2)).toBe(want.amountUsd)
    expect(Number(q.comparableUsd)).toBeGreaterThan(Number(q.amountUsd))
    expect((q.addedComponents as Array<{ component: string; basis: string }>)[0]).toMatchObject({
      component: 'insurance',
      basis: 'default_pct',
    })
    expect(
      (await opsDb.freightRequest.findFirstOrThrow({ where: { orderId: ids.order } })).status
    ).toBe('quoted')

    const v = (await freight.freightView(ids.ref))!
    expect(v.quotes[0]).toMatchObject({ arrives: '2027-02-03', spareDays: 12, expired: false })
    expect(v.quotes[0]!.margin?.floorBreach).toBe(false)
    expect(v.recommended.id).toBe(ids.quote)
  })

  it('booking: paused, expired and below-floor guards; the effect books shipment A', async () => {
    await opsDb.order.update({
      where: { id: ids.order },
      data: {
        freightBookingPausedAt: new Date(),
        freightBookingPausedReason: 'Inspection on hold',
      },
    })
    await expect(
      freight.bookFreight(helper, { orderRef: ids.ref, quoteId: ids.quote, reason: null })
    ).rejects.toThrow(/paused: Inspection on hold/)
    await opsDb.order.update({
      where: { id: ids.order },
      data: { freightBookingPausedAt: null, freightBookingPausedReason: null },
    })

    await opsDb.freightQuote.update({
      where: { id: ids.quote },
      data: { validUntil: new Date('2026-11-01T00:00:00Z') },
    })
    await expect(
      freight.bookFreight(helper, { orderRef: ids.ref, quoteId: ids.quote, reason: null })
    ).rejects.toThrow(/expired on 2026-11-01/)
    await opsDb.freightQuote.update({ where: { id: ids.quote }, data: { validUntil: null } })

    await opsDb.order.update({
      where: { id: ids.order },
      data: {
        estimateAed: {
          revenue: '85000',
          supplier: '80000',
          freight: '3672.5',
          duty: '0',
          inspection: '0',
          bank: '0',
          marginPct: '5',
        },
      },
    })
    await expect(
      freight.bookFreight(helper, { orderRef: ids.ref, quoteId: ids.quote, reason: 'x' })
    ).rejects.toThrow(/below the 12% floor/)
    await expect(
      freight.bookFreight(owner, { orderRef: ids.ref, quoteId: ids.quote, reason: ' ' })
    ).rejects.toThrow(/Say why/)
    requests.length = 0
    await freight.bookFreight(owner, {
      orderRef: ids.ref,
      quoteId: ids.quote,
      reason: 'Client pays the difference',
    })
    expect(requests[0]).toMatchObject({ actionKey: 'book_freight', subjectId: ids.order })
    expect(String(requests[0]!.sourceVersion)).toMatch(new RegExp(`^book:${ids.quote}:`))
    expect((await opsDb.freightQuote.findUniqueOrThrow({ where: { id: ids.quote } })).status).toBe(
      'selected'
    )

    await opsDb.$transaction((tx) =>
      freight.markFreightBooked(tx, ids.quote, '00000000-0000-7000-8000-000000000000')
    )
    const s = await opsDb.shipment.findFirstOrThrow({ where: { orderId: ids.order } })
    expect(s).toMatchObject({
      label: 'A',
      status: 'booked',
      forwarderId: ids.fwd,
      freightQuoteId: ids.quote,
      mode: 'sea_lcl',
    })
    expect(
      (await opsDb.freightQuote.findUniqueOrThrow({ where: { id: ids.quote } })).bookedAt
    ).not.toBeNull()
  })
})
