import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 29 on the local database (S22-T05): close as lost records the reason, the winning price and who won, makes
 * the quotation Lost, stops follow-ups and writes the supplier flag and the lesson; "other" needs a note.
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
vi.mock('../../inngest/emit-batch', () => ({ emitEvents: async (e: unknown[]) => e.length }))

const { closeEnquiryLost, closeForm } = await import('./close')

describe.skipIf(!DB_URL)('close as lost · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  let owner = { id: '', role: 'owner' }
  const ids = { enquiry: '', ref: '', stage: '', quotation: '', supplier: '' }

  beforeAll(async () => {
    owner = {
      id: (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id,
      role: 'owner',
    }
    const e = await opsDb.enquiry.findFirstOrThrow({
      where: { stage: 'quoted', clientId: { not: null } },
      select: { id: true, ref: true, stage: true },
    })
    Object.assign(ids, { enquiry: e.id, ref: e.ref, stage: e.stage })
    ids.supplier = (await opsDb.company.findFirstOrThrow({ select: { id: true } })).id
    ids.quotation = (
      await opsDb.quotation.create({
        data: {
          enquiryId: e.id,
          number: `INDUS/Q4${Date.now().toString().slice(-6)}`,
          currency: 'USD',
          vatTreatment: 'export_zero_rated',
          status: 'sent',
          sentAt: new Date(),
          total: new Prisma.Decimal(142000),
          landedTotalAed: new Prisma.Decimal('504968.75'),
          fxRateToAed: new Prisma.Decimal('3.6725'),
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.lesson WHERE "sourceId" = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "subjectId" = $1::uuid`,
        ids.quotation
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.quotation WHERE id = $1::uuid`, ids.quotation)
      await t.$executeRawUnsafe(
        `UPDATE ops.enquiry SET stage = $2::ops."EnquiryStage", "lostReason" = NULL, "lostWinningPrice" = NULL, "lostWinningCcy" = NULL, "lostToName" = NULL, "closedAt" = NULL WHERE id = $1::uuid`,
        ids.enquiry,
        ids.stage
      )
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('reads the form with the latest sent quotation', async () => {
    const f = await closeForm(ids.ref, { canSeeMargins: true })
    expect(f?.quotation?.id).toBe(ids.quotation)
    expect(f?.quotation?.landedTotal).toBeCloseTo(137500, 0)
    expect((await closeForm(ids.ref, { canSeeMargins: false }))?.quotation?.landedTotal).toBeNull()
  })

  it('needs a note for "other", then closes as lost with the gap, the flag and the lesson', async () => {
    const base = {
      enquiryId: ids.enquiry,
      reason: 'other' as const,
      note: null,
      winningPrice: 128500,
      winningCcy: 'USD',
      lostToName: 'Another distributor',
      supplierFlags: [
        { companyId: ids.supplier, tradeId: null, name: 'Example Valve Co', trade: 'gasket' },
      ],
      lesson: 'Quote gaskets from a second source next time.',
      notifySuppliers: true,
    }
    await expect(closeEnquiryLost(owner, base)).rejects.toThrow(/Say why it was lost/)
    const out = await closeEnquiryLost(owner, { ...base, reason: 'price' })
    expect(out).toEqual({ stage: 'lost', gap: '−9.5% · our cost was 7% above' })
    const e = await opsDb.enquiry.findUniqueOrThrow({ where: { id: ids.enquiry } })
    expect(e).toMatchObject({
      stage: 'lost',
      lostReason: 'price',
      lostWinningCcy: 'USD',
      lostToName: 'Another distributor',
    })
    expect(Number(e.lostWinningPrice)).toBe(128500)
    const q = await opsDb.quotation.findUniqueOrThrow({
      where: { id: ids.quotation },
      select: { status: true },
    })
    expect(q.status).toBe('lost')
    const lessons = await opsDb.lesson.findMany({
      where: { sourceId: ids.enquiry },
      orderBy: { createdAt: 'asc' },
    })
    expect(lessons.map((l) => l.scope)).toEqual(['supplier', 'client'])
    expect(lessons[0]!.effect).toEqual({ priceReview: true })
  })
})
