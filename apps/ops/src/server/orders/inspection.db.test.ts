import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 42 on the local database (S25-T02): a Helper cannot release with an exception (service and trigger); a hold
 * pauses the freight booking and asks for the two drafts; a reissued certificate that checks ok lifts the hold; the
 * release moves the PO to inspected and the order on to freight.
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
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async () => undefined,
  emitEvent: async () => true,
}))
vi.mock('../assistant/request', () => ({
  requestAction: async (r: { actionKey: string; subjectId: string }) => {
    requests.push(r)
    return 'id'
  },
}))

const insp = await import('./inspection')

describe.skipIf(!DB_URL)('inspection check · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', po: '', inspection: '', ref: `SO-5${stamp}` }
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
      where: { isClient: false },
      select: { id: true },
    })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2098-9${stamp}`,
          title: 'Inspection fixture',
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
          clientPoNumber: 'PO-INSP',
          currency: 'USD',
          orderValue: new Prisma.Decimal('9000'),
          total: new Prisma.Decimal('9000'),
          stage: 'production',
        },
        select: { id: true },
      })
    ).id
    ids.po = (
      await opsDb.supplierPo.create({
        data: {
          orderId: ids.order,
          supplierId: supplier.id,
          number: `INDUS/PO9${stamp}`,
          status: 'in_production',
          currency: 'EUR',
          total: new Prisma.Decimal('7000'),
          holdUntilClientAdvance: false,
          inspectionRequired: true,
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.document WHERE "orderId" = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.order_exception WHERE "orderId" = $1::uuid`,
        ids.order
      )
      if (ids.inspection)
        await t.$executeRawUnsafe(`DELETE FROM ops.inspection WHERE id = $1::uuid`, ids.inspection)
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_po WHERE id = $1::uuid`, ids.po)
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

  it('books, records a hold point and refuses a Helper’s exception in the service and the trigger', async () => {
    ids.inspection = await insp.bookInspection(owner, {
      supplierPoId: ids.po,
      location: 'Works, Example Town',
      scheduledAt: '2026-12-10',
      inspectorKind: 'client_tpi',
      inspectorName: 'Example Inspection Co',
    })
    await expect(
      insp.bookInspection(owner, {
        supplierPoId: ids.po,
        location: 'x x',
        scheduledAt: '2026-12-10',
        inspectorKind: 'indus',
        inspectorName: null,
      })
    ).rejects.toThrow(/already has an inspection/)
    await opsDb.inspectionDocumentCheck.create({
      data: {
        inspectionId: ids.inspection,
        documentKind: 'mill_test_certificate',
        against: 'Whole PO',
        status: 'pending',
      },
    })
    await insp.addItpItem(owner, {
      inspectionId: ids.inspection,
      name: 'Hydrotest',
      pointType: 'hold_point',
    })
    const item = await opsDb.inspectionItem.findFirstOrThrow({
      where: { inspectionId: ids.inspection },
    })
    await insp.recordItpResult(helper, { itemId: item.id, result: 'pass', note: null })
    expect(
      (await opsDb.inspection.findUniqueOrThrow({ where: { id: ids.inspection } })).status
    ).toBe('in_progress')

    await expect(
      insp.recordInspectionDecision(helper, {
        inspectionId: ids.inspection,
        decision: 'release_with_exception',
        reason: 'Client agreed',
      })
    ).rejects.toThrow(/Only the Owner/)
    await expect(
      su.$executeRawUnsafe(
        `UPDATE ops.inspection SET status = 'released_with_exception', "decidedById" = gen_random_uuid() WHERE id = $1::uuid`,
        ids.inspection
      )
    ).rejects.toThrow(/only the active owner/)
    await expect(
      insp.recordInspectionDecision(helper, {
        inspectionId: ids.inspection,
        decision: 'release',
        reason: null,
      })
    ).rejects.toThrow(/certificate/)
  })

  it('a hold pauses freight and asks for both drafts; a reissued certificate lifts it; release moves PO and order', async () => {
    requests.length = 0
    expect(
      await insp.recordInspectionDecision(helper, {
        inspectionId: ids.inspection,
        decision: 'hold',
        reason: 'MTC missing',
      })
    ).toBe('hold')
    expect(
      (await opsDb.order.findUniqueOrThrow({ where: { id: ids.order } })).freightBookingPausedReason
    ).toBe('MTC missing')
    expect(requests.map((r) => r.actionKey).sort()).toEqual([
      'client_tpi_notice',
      'inspection_certificate_query',
    ])
    const view = (await insp.inspectionView(ids.ref))!
    expect(view.freightPausedReason).toBe('MTC missing')
    expect(view.pos[0]!.inspection!.raised).toEqual([
      { label: 'Freight booking paused', state: 'Auto' },
    ])

    const r = await insp.recordCertificate(helper, {
      inspectionId: ids.inspection,
      kind: 'mill_test_certificate',
      number: 'MTC-1',
      standard: 'EN 10204 3.1',
      heats: ['H1001'],
      linePosition: null,
      setsCovered: null,
      grade: null,
    })
    expect(r).toEqual({ sentence: 'Checked 1 MTC against the ITP; all ok.', lifted: true })
    expect(
      (await opsDb.inspection.findUniqueOrThrow({ where: { id: ids.inspection } })).status
    ).toBe('passed')
    expect(
      (await opsDb.order.findUniqueOrThrow({ where: { id: ids.order } })).freightBookingPausedAt
    ).toBeNull()

    expect(
      await insp.recordInspectionDecision(helper, {
        inspectionId: ids.inspection,
        decision: 'release',
        reason: null,
      })
    ).toBe('released')
    expect((await opsDb.supplierPo.findUniqueOrThrow({ where: { id: ids.po } })).status).toBe(
      'inspected'
    )
    expect((await opsDb.order.findUniqueOrThrow({ where: { id: ids.order } })).stage).toBe(
      'freight'
    )
  })
})
