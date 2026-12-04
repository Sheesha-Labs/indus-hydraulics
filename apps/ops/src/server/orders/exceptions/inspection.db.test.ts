import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../../mail-send/testing/fixture'

/**
 * Board 196 on the local database (S28-T02): a hold on board 42 opens the failed-inspection exception; the rework
 * plan moves the client date on working days; the re-inspection copies only the failed points; charging the supplier
 * writes a proposed deduction and an inspection cost and sends the order back to production; the two drafts name no
 * supplier (client) and no client (supplier); an agreed deduction comes off the balance; a released re-inspection
 * resolves the exception and moves the order to freight.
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

const insp = await import('../inspection')
const ex = await import('./inspection')
const { balanceDue } = await import('../../money/payments')

describe.skipIf(!DB_URL)('failed inspection loop · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = {
    enquiry: '',
    order: '',
    po: '',
    contact: '',
    inspection: '',
    re: '',
    ref: `SO-7${stamp}`,
    supplierName: '',
  }
  let owner = { id: '', role: 'owner' as const }

  beforeAll(async () => {
    const o = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    owner = { id: o.id, role: 'owner' }
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    const supplier = await opsDb.company.findFirstOrThrow({
      where: { isClient: false },
      select: { id: true, name: true },
    })
    ids.supplierName = supplier.name
    ids.contact = (
      await opsDb.contact.create({
        data: { companyId: supplier.id, firstName: 'Pat', email: `pat${stamp}@supplier.example` },
        select: { id: true },
      })
    ).id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2096-7${stamp}`,
          title: 'Failed inspection fixture',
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
        clientPoNumber: `PO-CL-${stamp}`,
        currency: 'USD',
        orderValue: new Prisma.Decimal('12000'),
        total: new Prisma.Decimal('12000'),
        stage: 'production',
        deliveryPoint: 'Site',
        requiredDeliveryDate: new Date('2025-12-01T00:00:00Z'),
        lines: {
          create: [
            {
              lineNo: 1,
              clientPartNo: 'CPN-1',
              description: 'Globe valve',
              qty: new Prisma.Decimal(6),
              uom: 'pcs',
              rate: new Prisma.Decimal(1000),
              amount: new Prisma.Decimal(6000),
            },
            {
              lineNo: 2,
              description: 'Gasket set',
              qty: new Prisma.Decimal(6),
              uom: 'set',
              rate: new Prisma.Decimal(1000),
              amount: new Prisma.Decimal(6000),
            },
          ],
        },
      },
      select: { id: true, lines: { orderBy: { lineNo: 'asc' }, select: { id: true } } },
    })
    ids.order = order.id
    ids.po = (
      await opsDb.supplierPo.create({
        data: {
          orderId: ids.order,
          supplierId: supplier.id,
          contactId: ids.contact,
          number: `INDUS/PO7${stamp}`,
          status: 'in_production',
          currency: 'EUR',
          total: new Prisma.Decimal('10000'),
          advancePct: new Prisma.Decimal('30'),
          holdUntilClientAdvance: false,
          inspectionRequired: true,
          readyDatePromised: new Date('2025-11-10T00:00:00Z'),
          lines: {
            create: [
              {
                orderLineId: order.lines[0]!.id,
                position: 1,
                description: 'Globe valve',
                qty: new Prisma.Decimal(6),
                unitPrice: new Prisma.Decimal(1000),
                amount: new Prisma.Decimal(6000),
              },
            ],
          },
        },
        select: { id: true },
      })
    ).id
    ids.inspection = (
      await opsDb.inspection.create({
        data: {
          supplierPoId: ids.po,
          scheduledAt: new Date('2025-11-04T05:00:00Z'),
          bookedAt: new Date(),
          inspectorKind: 'third_party',
          inspectorName: 'Example Inspection Co',
          status: 'in_progress',
          items: {
            create: [
              {
                name: 'Hold point 3 · body hydrotest',
                pointType: 'hold_point',
                result: 'pass',
                position: 1,
              },
              {
                name: 'Hold point 4 · seat leakage',
                pointType: 'hold_point',
                result: 'fail',
                position: 2,
              },
              {
                name: 'Hold point 5 · retest',
                pointType: 'hold_point',
                result: 'fail',
                position: 3,
              },
            ],
          },
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_po_adjustment WHERE "supplierPoId" = $1::uuid`,
        ids.po
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.order_exception WHERE "orderId" = $1::uuid`,
        ids.order
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.order_cost WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.inspection WHERE "supplierPoId" = $1::uuid`,
        ids.po
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_po WHERE id = $1::uuid`, ids.po)
      await t.$executeRawUnsafe(`DELETE FROM ops.order_line WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(`DELETE FROM ops.contact WHERE id = $1::uuid`, ids.contact)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('a hold opens the exception once; the rework plan moves the client date on working days', async () => {
    await insp.recordInspectionDecision(owner, {
      inspectionId: ids.inspection,
      decision: 'hold',
      reason: 'Seat leakage on 2 of 6',
    })
    const v0 = (await ex.inspectionFailureView(ids.ref))!
    expect(v0.exceptionId).toBeTruthy()
    expect(v0.title).toMatch(/^Inspection hold · .+ lot 1$/)
    expect(v0.inspection!.failedPoints.map((p) => p.name)).toEqual([
      'Hold point 4 · seat leakage',
      'Hold point 5 · retest',
    ])
    expect(v0.clientDate).toBeNull()
    expect(v0.costDefault).toBe('charge_supplier')
    // A second hold path (the detect job) finds the same exception.
    await opsDb.$transaction((tx) => ex.openFromInspection(tx, ids.inspection, { kind: 'system' }))
    expect(await opsDb.orderException.count({ where: { orderId: ids.order } })).toBe(1)

    await ex.recordReworkPlan(owner, {
      exceptionId: v0.exceptionId!,
      reworkReadyBy: '2025-11-14',
      note: 'Lap seats and retest',
    })
    const v1 = (await ex.inspectionFailureView(ids.ref))!
    expect(v1.suggestedReinspectionOn).toBe('2025-11-17')
    expect(v1.clientDate!.before).toBe('2025-12-01')
    expect(v1.clientDate!.after > '2025-12-01').toBe(true)
    expect(v1.clientDate!.slipWorkingDays).toBeGreaterThan(0)
    expect(v1.affectedLines.map((l) => l.lineNo)).toEqual([1])
  })

  it('re-inspects only the failed points and charges the supplier', async () => {
    const v = (await ex.inspectionFailureView(ids.ref))!
    ids.re = await ex.scheduleReinspection(owner, {
      exceptionId: v.exceptionId!,
      scheduledAt: '2025-11-17T09:00:00+04:00',
    })
    const re = await opsDb.inspection.findUniqueOrThrow({
      where: { id: ids.re },
      select: { reinspectionOfId: true, inspectorName: true, items: { select: { name: true } } },
    })
    expect(re.reinspectionOfId).toBe(ids.inspection)
    expect(re.inspectorName).toBe('Example Inspection Co')
    expect(re.items.map((i) => i.name).sort()).toEqual([
      'Hold point 4 · seat leakage',
      'Hold point 5 · retest',
    ])
    await expect(
      ex.scheduleReinspection(owner, { exceptionId: v.exceptionId!, scheduledAt: '2025-11-18' })
    ).rejects.toThrow(/already booked/)

    await opsDb.order.update({ where: { id: ids.order }, data: { stage: 'inspection' } })
    await ex.allocateInspectionCost(owner, {
      exceptionId: v.exceptionId!,
      optionKey: 'charge_supplier',
      amount: '640',
      currency: 'eur',
      defectParty: 'supplier',
    })
    const adj = await opsDb.supplierPoAdjustment.findFirstOrThrow({
      where: { supplierPoId: ids.po },
    })
    expect(adj).toMatchObject({ kind: 'deduction', status: 'proposed', currency: 'EUR' })
    expect(adj.amount.toFixed(0)).toBe('640')
    expect(await opsDb.orderCost.count({ where: { orderId: ids.order, kind: 'inspection' } })).toBe(
      1
    )
    expect((await opsDb.order.findUniqueOrThrow({ where: { id: ids.order } })).stage).toBe(
      'production'
    )
    const after = (await ex.inspectionFailureView(ids.ref))!
    expect(after.status).toBe('decided')
    expect(after.decision?.optionKey).toBe('charge_supplier')
    await expect(
      ex.allocateInspectionCost(owner, {
        exceptionId: v.exceptionId!,
        optionKey: 'indus_absorbs',
        amount: '1',
        currency: 'EUR',
        defectParty: 'supplier',
      })
    ).rejects.toThrow(/already allocated/)
  })

  it('drafts the client update without the supplier and the rework email without the client', async () => {
    const v = (await ex.inspectionFailureView(ids.ref))!
    requests.length = 0
    await ex.draftClientInspectionUpdate(owner, v.exceptionId!)
    await ex.draftSupplierRework(owner, v.exceptionId!)
    expect(requests.map((r) => r.actionKey)).toEqual([
      'order_exception_email',
      'order_exception_email',
    ])
    const w = (await ex.inspectionFailureView(ids.ref))!
    const client = w.emails.find((e) => e.purpose === 'client_update')!
    const supplier = w.emails.find((e) => e.purpose === 'supplier_rework')!
    expect(client).toMatchObject({ mailbox: 'sales', kind: 'delivery_update' })
    expect(client.body).toContain(`PO-CL-${stamp}`)
    expect(client.body).toContain('line 1 (CPN-1)')
    expect(client.body).toContain('17 November')
    expect(client.body).not.toContain(ids.supplierName)
    expect(client.body).not.toMatch(/EUR|640|Example Inspection/)
    expect(supplier).toMatchObject({ mailbox: 'purchase', supplierPoId: ids.po })
    expect(supplier.body).toContain('EUR 640.00 will be deducted from the balance payment')
    expect(supplier.body).toContain('Hold point 4 · seat leakage and Hold point 5 · retest')
    expect(supplier.body).not.toContain(`PO-CL-${stamp}`)
    expect(supplier.body).not.toContain('Site')
  })

  it('an agreed deduction comes off the balance; a released re-inspection resolves the exception', async () => {
    expect(await balanceDue(ids.po, '10000.0000', 'EUR')).toBe('10000.0000')
    await opsDb.supplierPoAdjustment.updateMany({
      where: { supplierPoId: ids.po },
      data: { status: 'agreed', agreedAt: new Date() },
    })
    expect(await balanceDue(ids.po, '10000.0000', 'EUR')).toBe('9360.0000')

    for (const item of await opsDb.inspectionItem.findMany({ where: { inspectionId: ids.re } }))
      await insp.recordItpResult(owner, { itemId: item.id, result: 'pass', note: null })
    await insp.recordInspectionDecision(owner, {
      inspectionId: ids.re,
      decision: 'release',
      reason: null,
    })
    const v = (await ex.inspectionFailureView(ids.ref))!
    expect(v.status).toBe('resolved')
    expect(v.outcome).toBe('passed')
    expect((await opsDb.order.findUniqueOrThrow({ where: { id: ids.order } })).stage).toBe(
      'freight'
    )
  })
})
