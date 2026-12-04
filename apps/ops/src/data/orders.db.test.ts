import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../server/mail-send/testing/fixture'

/**
 * The order cockpit and the orders list on the local database (S22-T06): the header (stage track, meta, no CTA),
 * the rail (value in AED, advance, delivery, margin masked for a viewer without margins) and the list's views.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, captureMessage: () => undefined }))

const { getOrderCockpit } = await import('./order-cockpit')
const { listOrders } = await import('./orders')

describe.skipIf(!DB_URL)('orders · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const ref = `SO-9${Date.now().toString().slice(-6)}`
  let orderId = ''
  let quotationId = ''

  beforeAll(async () => {
    const e = await opsDb.enquiry.findFirstOrThrow({ where: { clientId: { not: null } }, select: { id: true, clientId: true } })
    const q = await opsDb.quotation.create({
      data: {
        enquiryId: e.id,
        number: `INDUS/Q5${Date.now().toString().slice(-6)}`,
        currency: 'USD',
        vatTreatment: 'export_zero_rated',
        status: 'won',
        fxRateToAed: new Prisma.Decimal('3.6725'),
        marginPct: new Prisma.Decimal('18.25'),
      },
      select: { id: true },
    })
    quotationId = q.id
    const o = await opsDb.order.create({
      data: {
        ref,
        enquiryId: e.id,
        quotationId: q.id,
        clientId: e.clientId!,
        clientPoNumber: 'PO-TEST-1',
        clientPoDate: new Date('2031-01-05'),
        currency: 'USD',
        orderValue: new Prisma.Decimal('100000'),
        total: new Prisma.Decimal('100000'),
        advancePct: new Prisma.Decimal('40'),
        advanceAmount: new Prisma.Decimal('40000'),
        requiredDeliveryDate: new Date('2031-02-10'),
        incoterm: 'DAP',
      },
      select: { id: true },
    })
    orderId = o.id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, orderId)
      await t.$executeRawUnsafe(`DELETE FROM ops.quotation WHERE id = $1::uuid`, quotationId)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('reads the cockpit: header, rail and the margin for a viewer with margins', async () => {
    const c = await getOrderCockpit(ref, true, new Date('2031-01-31T08:00:00Z'))
    expect(c).not.toBeNull()
    expect(c!.header.cta).toBeNull()
    expect(c!.header.meta.map((m) => m.label)).toEqual(['Client', 'Client PO', 'Quotation', 'Client delivery'])
    expect(c!.rail).toMatchObject({
      orderValue: 'USD 100,000',
      orderValueAed: 'AED 367,250',
      advance: { pct: '40%', amount: 'USD 40,000', status: 'Not requested' },
      delivery: { daysLeft: 10 },
      marginPct: '18.3%',
    })
  })

  it('masks the margin for a viewer without margins', async () => {
    expect((await getOrderCockpit(ref, false))!.rail.marginPct).toBeNull()
    expect(await getOrderCockpit('SO-0000000', true)).toBeNull()
  })

  it('lists it under Open and Advance, never Closed', async () => {
    const open = await listOrders({ view: 'open' }, false)
    const row = open.rows.find((r) => r.ref === ref)
    expect(row).toMatchObject({ stageWord: 'Confirmed', nextStep: 'Review order documents', margin: null })
    expect(open.counts.advance).toBeGreaterThanOrEqual(1)
    expect((await listOrders({ view: 'closed' }, true)).rows.some((r) => r.ref === ref)).toBe(false)
    expect((await listOrders({ view: 'advance' }, true)).rows.find((r) => r.ref === ref)?.margin).toBe('18.3%')
    // S24-T06: the advance column and search by SO.
    expect(row?.advance).toMatch(/^(Not required|Not requested|Requested |Part-paid |Received )/)
    expect((await listOrders({ view: 'open', q: ref.toLowerCase() }, false)).rows.map((r) => r.ref)).toEqual([ref])
    expect((await listOrders({ view: 'open', q: 'no-such-order-xyz' }, false)).rows).toEqual([])
  })
})
