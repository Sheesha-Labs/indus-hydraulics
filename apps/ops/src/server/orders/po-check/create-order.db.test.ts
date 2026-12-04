import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../../mail-send/testing/fixture'

/**
 * Board 69 on the local database (S22-T04): differences computed against the quotation; create is refused while one
 * waits; a Helper is refused above the guardrail; the Owner's create writes the order and its lines, wins the
 * quotation and the enquiry, cancels the line not ordered and emits ops/order.created after the commit; a second
 * create returns the same order.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const events: Array<{ name: string }> = []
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
vi.mock('../../../inngest/emit-batch', () => ({
  emitEvents: async (e: Array<{ name: string }>) => (events.push(...e), e.length),
}))

const { loadPoCheck } = await import('./load')
const { createOrderFromPo, decidePoDifference, orderRefFor } = await import('./decide')
const { createPoCheck } = await import('./create')

describe.skipIf(!DB_URL)('PO check and create order · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  let owner = { id: '', role: 'owner', name: 'Owner' }
  let helper = { id: '', role: 'helper', name: 'Helper' }
  const ids = { enquiry: '', quotation: '', check: '', enquiryRef: '', stage: '' }

  beforeAll(async () => {
    const o = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    const h = await opsDb.user.findFirstOrThrow({ where: { role: 'helper', status: 'active' } })
    owner = { id: o.id, role: 'owner', name: o.name }
    helper = { id: h.id, role: 'helper', name: h.name }
    // An enquiry whose SO number is free.
    const all = await opsDb.enquiry.findMany({
      where: { stage: 'quoted', clientId: { not: null } },
      select: { id: true, ref: true, stage: true },
    })
    const free = []
    for (const e of all)
      if (!(await opsDb.order.findUnique({ where: { ref: orderRefFor(e.ref) } }))) free.push(e)
    const e = free[0]!
    Object.assign(ids, { enquiry: e.id, enquiryRef: e.ref, stage: e.stage })
    const client = (
      await opsDb.enquiry.findUniqueOrThrow({ where: { id: e.id }, select: { clientId: true } })
    ).clientId
    const n = Date.now().toString().slice(-6)
    ids.quotation = (
      await opsDb.quotation.create({
        data: {
          enquiryId: e.id,
          clientId: client,
          number: `INDUS/Q5${n}`,
          currency: 'USD',
          vatTreatment: 'export_zero_rated',
          status: 'sent',
          sentAt: new Date(),
          marginPct: new Prisma.Decimal('15.2'),
          fxRateToAed: new Prisma.Decimal('3.6725'),
          lines: {
            create: [
              {
                position: 1,
                lineNo: 1,
                description: 'Trim set 2 inch CL300',
                qty: new Prisma.Decimal(8),
                uom: 'EA',
                rate: new Prisma.Decimal(3940),
                costUnitAed: new Prisma.Decimal(12000),
              },
              {
                position: 2,
                lineNo: 2,
                description: 'Trim set 4 inch CL600',
                qty: new Prisma.Decimal(12),
                uom: 'EA',
                rate: new Prisma.Decimal(7880),
                costUnitAed: new Prisma.Decimal(24000),
              },
              {
                position: 3,
                lineNo: 3,
                description: 'Positioner HART',
                qty: new Prisma.Decimal(14),
                uom: 'EA',
                rate: new Prisma.Decimal(2650),
                costUnitAed: new Prisma.Decimal(8000),
              },
            ],
          },
        },
        select: { id: true },
      })
    ).id
    const check = await opsDb.$transaction((tx) =>
      createPoCheck(tx, {
        enquiryId: e.id,
        quotationId: ids.quotation,
        messageId: null,
        companyId: client,
        file: null,
        actionId: null,
        flags: [],
        po: {
          isPurchaseOrder: true,
          poNumber: `PO-C-${n}`,
          poDate: '2031-01-05',
          currency: 'USD',
          quotationRefs: [],
          lines: [
            {
              position: 1,
              clientPartNo: null,
              description: 'Trim set 2 inch CL300',
              qty: 8,
              uom: 'EA',
              rate: 3940,
            },
            {
              position: 2,
              clientPartNo: null,
              description: 'Trim set 4 inch CL600',
              qty: 10,
              uom: 'EA',
              rate: 7880,
            },
          ],
          terms: {
            payment: '30% advance; balance 60 days from invoice',
            deliveryDate: '2031-04-01',
            incoterm: null,
            latePenalty: { ratePctPerWeek: 0.5, capPct: 5, text: '0.5% per week, max 5%' },
            documents: null,
            inspection: null,
            warranty: null,
          },
          authoriser: null,
          dropped: [],
        },
      })
    )
    ids.check = check.id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      const o = await t.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT "orderId"::text AS id FROM ops.po_check WHERE id = $1::uuid`,
        ids.check
      )
      if (o[0]?.id) {
        await t.$executeRawUnsafe(`DELETE FROM ops.order_line WHERE "orderId" = $1::uuid`, o[0].id)
        await t.$executeRawUnsafe(
          `UPDATE ops.document SET "orderId" = NULL WHERE "orderId" = $1::uuid`,
          o[0].id
        )
        await t.$executeRawUnsafe(
          `UPDATE ops.po_check SET "orderId" = NULL WHERE id = $1::uuid`,
          ids.check
        )
        await t.$executeRawUnsafe(
          `UPDATE ops.po_check_item SET "orderId" = NULL WHERE "poCheckId" = $1::uuid`,
          ids.check
        )
        await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, o[0].id)
      }
      await t.$executeRawUnsafe(`DELETE FROM ops.po_check WHERE id = $1::uuid`, ids.check)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.quotation_line WHERE "quotationId" = $1::uuid`,
        ids.quotation
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.quotation WHERE id = $1::uuid`, ids.quotation)
      await t.$executeRawUnsafe(
        `UPDATE ops.enquiry SET stage = $2::ops."EnquiryStage" WHERE id = $1::uuid`,
        ids.enquiry,
        ids.stage
      )
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('computes the differences against the quotation', async () => {
    const s = (await loadPoCheck(ids.check))!
    expect(s.lines.map((l) => [l.lineNo, l.check])).toEqual([
      [1, 'match'],
      [2, 'quantity'],
      [3, 'not_ordered'],
    ])
    expect(s.terms.find((t) => t.term === 'late_delivery')?.suggestion).toBe('owner_decision')
    expect(s.undecided.length).toBeGreaterThan(0)
    expect(s.margins.asQuoted).toBe(15.2)
    expect(s.margins.asOrdered).not.toBeNull()
  })

  it('refuses to create while a difference waits, and a Helper above the guardrail', async () => {
    await expect(createOrderFromPo(owner, ids.check)).rejects.toThrow(
      /Decide every difference first/
    )
    const s = (await loadPoCheck(ids.check))!
    for (const d of [
      ...s.lines.filter((l) => l.check !== 'match'),
      ...s.terms.filter((t) => !t.match),
    ])
      await decidePoDifference(owner, {
        poCheckId: ids.check,
        key: d.key,
        decision: d.key === 'term:late_delivery' ? 'owner_decision' : 'accept',
      })
    await expect(
      decidePoDifference(helper, {
        poCheckId: ids.check,
        key: 'term:late_delivery',
        decision: 'accept',
      })
    ).rejects.toThrow(/waits for the Owner/)
    await expect(createOrderFromPo(helper, ids.check)).rejects.toThrow(/created by the Owner/)
  })

  it('creates the order in one transaction, and a second create returns it', async () => {
    const out = await createOrderFromPo(owner, ids.check)
    expect(out).toEqual({ orderRef: orderRefFor(ids.enquiryRef), created: true })
    const order = await opsDb.order.findUniqueOrThrow({
      where: { ref: out.orderRef },
      include: { lines: true },
    })
    expect(order.lines.map((l) => [l.lineNo, Number(l.qty)])).toEqual([
      [1, 8],
      [2, 10],
    ])
    expect(Number(order.orderValue)).toBe(8 * 3940 + 10 * 7880)
    expect(Number(order.advancePct)).toBe(30)
    expect((order.estimateAed as { ownerDecisionPending: boolean }).ownerDecisionPending).toBe(true)
    const q = await opsDb.quotation.findUniqueOrThrow({
      where: { id: ids.quotation },
      select: { status: true },
    })
    expect(q.status).toBe('won')
    const e = await opsDb.enquiry.findUniqueOrThrow({
      where: { id: ids.enquiry },
      select: { stage: true },
    })
    expect(e.stage).toBe('won')
    const c = await opsDb.poCheck.findUniqueOrThrow({
      where: { id: ids.check },
      select: { status: true, orderId: true },
    })
    expect(c).toMatchObject({ status: 'order_created', orderId: order.id })
    expect(events.some((x) => x.name === 'ops/order.created')).toBe(true)
    expect(await createOrderFromPo(owner, ids.check)).toEqual({
      orderRef: out.orderRef,
      created: false,
    })
  })
})
