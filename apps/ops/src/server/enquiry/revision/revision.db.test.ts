import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../../mail-send/testing/fixture'

/**
 * Board 24 on the local database (S23-T01): a recorded client revision shows its impact; Apply changes the lines,
 * tells only the suppliers who must re-quote or drop (not a quantity whose price holds), sends the enquiry back to
 * Sourcing, pauses follow-up and runs once. Then the revision draft keeps the base number and is opened, not
 * duplicated, a second time.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const events: Array<{ name: string; data: Record<string, unknown> }> = []
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string; data: Record<string, unknown> }) => {
    events.push(e)
  },
  emitEvent: async () => true,
}))
const priced: string[] = []
vi.mock('../../pricing/price-quotation', () => ({
  priceQuotation: async (enquiryId: string) => {
    priced.push(enquiryId)
    return {}
  },
}))

const { recordClientRevision, loadRevision, applyClientRevision } = await import('./service')
const { draftRevision } = await import('./ready')

describe.skipIf(!DB_URL)('client revision · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = {
    enquiry: '',
    ref: `ENQ-2099-7${stamp}`,
    group: '',
    rfq: '',
    quotation: '',
    lines: [] as string[],
  }
  let owner = { id: '' }

  beforeAll(async () => {
    owner = {
      id: (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id,
    }
    const client = await opsDb.company.findFirstOrThrow({ select: { id: true } })
    const e = await opsDb.enquiry.create({
      data: {
        ref: ids.ref,
        title: 'Valve trim revision fixture',
        clientId: client.id,
        receivedVia: 'email',
        receivedAt: new Date(),
        stage: 'quoted',
        lines: {
          create: [
            {
              no: 1,
              description: 'Ball valve 2 inch CL300',
              qty: new Prisma.Decimal(10),
              uom: 'EA',
              status: 'quoted',
            },
            {
              no: 2,
              description: 'Gate valve 4 inch CL600',
              qty: new Prisma.Decimal(4),
              uom: 'EA',
              status: 'quoted',
            },
            {
              no: 3,
              description: 'Stud bolt B7 5/8 x 4',
              qty: new Prisma.Decimal(100),
              uom: 'EA',
              status: 'quoted',
            },
          ],
        },
      },
      select: { id: true, lines: { orderBy: { no: 'asc' }, select: { id: true } } },
    })
    ids.enquiry = e.id
    ids.lines = e.lines.map((l) => l.id)
    ids.group = (
      await opsDb.tradeGroup.create({
        data: { enquiryId: e.id, name: 'Valves' },
        select: { id: true },
      })
    ).id
    await opsDb.enquiryLine.updateMany({
      where: { id: { in: ids.lines } },
      data: { tradeGroupId: ids.group },
    })
    ids.rfq = (
      await opsDb.supplierRfq.create({
        data: {
          ref: `IH-RFQ-2099-P${stamp}`,
          enquiryId: e.id,
          tradeGroupId: ids.group,
          status: 'sent',
          lines: {
            create: ids.lines.map((lineId, i) => ({
              lineId,
              position: i + 1,
              qtyAsked: new Prisma.Decimal(1),
            })),
          },
        },
        select: { id: true },
      })
    ).id
    ids.quotation = (
      await opsDb.quotation.create({
        data: {
          enquiryId: e.id,
          clientId: client.id,
          baseNumber: Number(`9${stamp}`),
          number: `INDUS/Q9${stamp}`,
          currency: 'USD',
          vatTreatment: 'export_zero_rated',
          status: 'sent',
          sentAt: new Date(),
          lines: {
            create: ids.lines.map((enquiryLineId, i) => ({
              enquiryLineId,
              position: i + 1,
              lineNo: i + 1,
              description: `Line ${i + 1}`,
              qty: new Prisma.Decimal(1),
              uom: 'EA',
              rate: new Prisma.Decimal(100),
            })),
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
        `DELETE FROM ops.quotation_line WHERE "quotationId" IN (SELECT id FROM ops.quotation WHERE "enquiryId" = $1::uuid)`,
        `DELETE FROM ops.quotation WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.supplier_rfq_line WHERE "rfqId" IN (SELECT id FROM ops.supplier_rfq WHERE "enquiryId" = $1::uuid)`,
        `DELETE FROM ops.supplier_rfq WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry_revision WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry_line WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.trade_group WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry WHERE id = $1::uuid`,
      ])
        await t.$executeRawUnsafe(sql, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('records R2 and shows the impact per line and per RFQ', async () => {
    const { label } = await recordClientRevision(owner, {
      enquiryId: ids.enquiry,
      note: 'Client email of today',
      revised: [
        { lineId: ids.lines[0]!, description: 'Ball valve 2 inch CL300', qty: 16, uom: 'EA' },
        { lineId: ids.lines[1]!, description: 'Gate valve 4 inch CL600', qty: 2, uom: 'EA' },
        { description: 'Blind flange 6 inch CL300', qty: 3, uom: 'EA', tradeGroupId: ids.group },
      ],
    })
    expect(label).toBe('R2')
    const v = (await loadRevision(ids.ref, 'R2'))!
    expect(v.changes).toBe(4)
    const by = Object.fromEntries(v.impact.rows.map((r) => [r.lineNo ?? 'new', r.impact]))
    expect(by).toEqual({ 1: 're_quote', 2: 'holds', 3: 'drop', new: 'allocate' })
    expect(v.rfqs).toEqual([
      {
        rfqId: ids.rfq,
        rfqRef: `IH-RFQ-2099-P${stamp}`,
        sentence: 're-quote #1, add new line, drop #3',
      },
    ])
  })

  it('applies once: lines, stage, follow-up paused, and only the suppliers who must hear', async () => {
    events.length = 0
    const out = await applyClientRevision(owner, { enquiryRef: ids.ref, label: 'R2' })
    expect(out).toEqual({ label: 'R2', needsNewPrices: true, supplierChanges: 3 })
    const lines = await opsDb.enquiryLine.findMany({
      where: { enquiryId: ids.enquiry },
      orderBy: { no: 'asc' },
      select: { no: true, qty: true, status: true, cancelledAt: true, statusReason: true },
    })
    expect(lines.map((l) => [l.no, Number(l.qty), l.status])).toEqual([
      [1, 16, 'sourcing'],
      [2, 2, 'quoted'],
      [3, 100, 'cancelled'],
      [4, 3, 'sourcing'],
    ])
    expect(lines[2]!.statusReason).toBe('Removed by client revision R2')
    const e = await opsDb.enquiry.findUniqueOrThrow({
      where: { id: ids.enquiry },
      select: { stage: true },
    })
    expect(e.stage).toBe('sourcing')
    const q = await opsDb.quotation.findUniqueOrThrow({
      where: { id: ids.quotation },
      select: { status: true, clientStatus: true, remindersPausedUntil: true },
    })
    expect(q.status).toBe('sent')
    expect(q.clientStatus).toBe('asked_for_changes')
    expect(q.remindersPausedUntil).not.toBeNull()
    const changed = events.find((x) => x.name === 'ops/enquiry.lines.changed')!
    const kinds = (changed.data.changes as unknown as Array<{ lineNo: number; kind: string }>).map(
      (c) => `${c.lineNo}:${c.kind}`
    )
    expect(kinds.sort()).toEqual(['1:change_quantity', '3:drop_lines', '4:add_lines'])
    expect(events.some((x) => x.name === 'ops/enquiry.revision.applied')).toBe(true)
    // Once.
    events.length = 0
    const again = await applyClientRevision(owner, { enquiryRef: ids.ref, label: 'R2' })
    expect(again.supplierChanges).toBe(0)
    expect(events).toEqual([])
    await expect(
      recordClientRevision(owner, {
        enquiryId: ids.enquiry,
        revised: [{ description: 'x', qty: 1 }],
      })
    ).rejects.toThrow(/already applied/)
  })

  it('drafts R2 with the same base number, once', async () => {
    const d = await draftRevision({ quotationId: ids.quotation, reason: 'client_revision' }, owner)
    expect(d).toMatchObject({ label: 'R2', created: true })
    const r2 = await opsDb.quotation.findUniqueOrThrow({
      where: { id: d.quotationId },
      select: {
        kind: true,
        revision: true,
        baseNumber: true,
        supersedesId: true,
        number: true,
        status: true,
      },
    })
    expect(r2).toMatchObject({
      kind: 'revision',
      revision: 2,
      baseNumber: Number(`9${stamp}`),
      supersedesId: ids.quotation,
      number: null,
      status: 'draft',
    })
    expect(priced).toContain(ids.enquiry)
    const again = await draftRevision({ quotationId: ids.quotation, reason: 'discount' }, owner)
    expect(again).toEqual({ quotationId: d.quotationId, label: 'R2', created: false })
  })
})
