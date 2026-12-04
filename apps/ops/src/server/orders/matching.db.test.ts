import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 71 on the local database (S24-T05): the supplier's acknowledgement recorded against a sent PO acknowledges
 * it; a different facing grade and a packing charge are differences; asking the supplier puts one in query with a
 * task; the Owner accepts the other with a reason; the gate opens only when both are cleared, and a corrected
 * acknowledgement resolves what it no longer shows.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const events: string[] = []
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string }) => {
    events.push(e.name)
  },
  emitEvent: async () => true,
}))

const m = await import('./matching')

describe.skipIf(!DB_URL)('supplier order matching · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', po: '' }
  let owner = { id: '', role: 'owner' as const }

  beforeAll(async () => {
    owner = {
      id: (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id,
      role: 'owner',
    }
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    const supplier = await opsDb.company.findFirstOrThrow({
      where: { isClient: false },
      select: { id: true },
    })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2098-9${stamp}`,
          title: 'Matching fixture',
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
        ref: `SO-5${stamp}`,
        enquiryId: ids.enquiry,
        clientId: client.id,
        clientPoNumber: 'PO-MATCH',
        currency: 'USD',
        orderValue: new Prisma.Decimal('20000'),
        total: new Prisma.Decimal('20000'),
        stage: 'production',
        lines: {
          create: [
            {
              lineNo: 1,
              description: 'Gate valve',
              qty: new Prisma.Decimal(8),
              uom: 'EA',
              rate: new Prisma.Decimal('2000'),
              amount: new Prisma.Decimal('16000'),
            },
            {
              lineNo: 2,
              description: 'Seal kit',
              qty: new Prisma.Decimal(20),
              uom: 'EA',
              rate: new Prisma.Decimal('200'),
              amount: new Prisma.Decimal('4000'),
            },
          ],
        },
      },
      select: { id: true, lines: { orderBy: { lineNo: 'asc' }, select: { id: true } } },
    })
    ids.order = o.id
    ids.po = (
      await opsDb.supplierPo.create({
        data: {
          orderId: o.id,
          supplierId: supplier.id,
          status: 'sent',
          currency: 'EUR',
          incoterm: 'FCA',
          incotermPlace: 'Genoa',
          total: new Prisma.Decimal('13920'),
          holdUntilClientAdvance: false,
          sentAt: new Date(),
          lines: {
            create: [
              {
                orderLineId: o.lines[0]!.id,
                position: 1,
                description: 'Gate valve 2 inch CL300, Stellite 6 facing',
                qty: new Prisma.Decimal(8),
                unitPrice: new Prisma.Decimal('1240'),
                amount: new Prisma.Decimal('9920'),
              },
              {
                orderLineId: o.lines[1]!.id,
                position: 2,
                description: 'Seal kit NBR',
                qty: new Prisma.Decimal(20),
                unitPrice: new Prisma.Decimal('200'),
                amount: new Prisma.Decimal('4000'),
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
      for (const sql of [
        `DELETE FROM ops.order_match_issue WHERE "supplierPoId" = $1::uuid`,
        `DELETE FROM ops.task WHERE "subjectId" = $1::uuid`,
        `DELETE FROM ops.supplier_po_line WHERE "supplierPoId" = $1::uuid`,
        `DELETE FROM ops.document WHERE "subjectId" = $1::uuid`,
        `DELETE FROM ops.supplier_po WHERE id = $1::uuid`,
      ])
        await t.$executeRawUnsafe(sql, ids.po)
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

  const entry = (facing: string, packing: number) => ({
    poId: ids.po,
    kind: 'acknowledgement' as const,
    ref: `OC-${stamp}-${facing}`,
    date: null,
    incoterm: 'FCA Genoa',
    charges: packing ? { packing } : {},
    lines: [
      {
        position: 1,
        description: `Gate valve 2" CL300 ${facing} facing`,
        qty: 8,
        unitPrice: 1240,
        readyDate: null,
      },
      { position: 2, description: null, qty: 20, unitPrice: 200, readyDate: null },
    ],
  })

  it('records the acknowledgement, acknowledges the PO and finds the two differences', async () => {
    const gate = await m.recordSupplierAck(owner, entry('Stellite 12', 480))
    expect(gate).toEqual({
      open: false,
      linesMatched: 1,
      linesTotal: 2,
      chargesMatched: 0,
      chargesTotal: 1,
    })
    const po = await opsDb.supplierPo.findUniqueOrThrow({
      where: { id: ids.po },
      select: { status: true, acknowledgedAt: true },
    })
    expect(po.status).toBe('acknowledged')
    expect(po.acknowledgedAt).not.toBeNull()
    const v = await m.chainView(ids.po)
    expect(v.issues.map((i) => [i.chainCell, i.status])).toEqual([
      ['line:1:description', 'open'],
      ['charge:packing', 'open'],
    ])
  })

  it('a query is a task and stays in query; the Owner accepts the other; then the gate opens on correction', async () => {
    const v = await m.chainView(ids.po)
    const facing = v.issues.find((i) => i.field === 'description')!
    const packing = v.issues.find((i) => i.field === 'charge')!
    await m.resolveMatchIssue(owner, {
      issueId: facing.id,
      option: 'ask_supplier_to_correct',
      reason: null,
    })
    expect(await opsDb.task.count({ where: { subjectId: ids.po, status: 'open' } })).toBe(1)
    await expect(
      m.resolveMatchIssue(
        { ...owner, role: 'helper' as never },
        { issueId: packing.id, option: 'accept', reason: 'x' }
      )
    ).rejects.toThrow(/Only the Owner/)
    let gate = await m.resolveMatchIssue(owner, {
      issueId: packing.id,
      option: 'accept',
      reason: 'Packing agreed on the call',
    })
    expect(gate.open).toBe(false)
    events.length = 0
    gate = await m.recordSupplierAck(owner, entry('Stellite 6', 480))
    expect(gate).toEqual({
      open: true,
      linesMatched: 2,
      linesTotal: 2,
      chargesMatched: 1,
      chargesTotal: 1,
    })
    expect(events).toContain('ops/supplier.payment.gate.opened')
    const after = await m.chainView(ids.po)
    expect(after.issues.find((i) => i.field === 'description')?.status).toBe('resolved')
  })
})
