import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { localDatabaseUrl } from '../../mail-send/testing/fixture'

/**
 * S20-T06 on the local database: a supplier price becomes a historic confirmed line with the printed string kept
 * and the FX locked at the dated rate; a flagged decimal is refused until a reading is chosen, and a reading that is
 * not one of the printed readings is refused (no retyping); same part merges as an equivalence; the summary counts
 * what the job created and what is left.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
  withScope: () => undefined,
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../../inngest/emit', () => ({
  emitEvent: async () => true,
  emitEventOrThrow: async () => undefined,
}))

const { opsDb, PrismaClient } = await import('@indus/ops-db')
const su = new PrismaClient({ datasourceUrl: SUPER })
await import('./index')
const cand = await import('../candidates')
const svc = await import('../service')
const review = await import('../review')
const { importSummary } = await import('../summary')

const TAG = `prc${Date.now()}`.toUpperCase()

describe.skipIf(!DB_URL)('price history and summary · local database', () => {
  let userId: string
  let jobId: string
  let supplierId: string
  let enquiryId: string

  beforeAll(async () => {
    userId = (
      await opsDb.user.findFirstOrThrow({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    ).id
    jobId = (await svc.createImportJob({ sources: ['legacy_admin'], monthsBack: 24, userId })).id
    supplierId = (
      await opsDb.company.create({
        data: { name: `Example Valve Co ${TAG}`, isSupplier: true },
        select: { id: true },
      })
    ).id
    enquiryId = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2097-${String(Date.now()).slice(-6)}`,
          title: TAG,
          receivedVia: 'legacy_admin',
          receivedAt: new Date('2025-05-01'),
        },
        select: { id: true },
      })
    ).id
    for (const [entity, key, target] of [
      ['company', `public.suppliers:${TAG}`, supplierId],
      ['enquiry', `public.enquiries:${TAG}`, enquiryId],
    ] as const)
      await opsDb.importCandidate.create({
        data: {
          jobId,
          entity,
          sourceSystem: 'legacy_admin',
          sourceKey: key,
          payload: {},
          confidence: 'sure',
          status: 'accepted',
          targetType: entity,
          targetId: target,
        },
      })
    for (const n of [1, 2])
      await opsDb.importCandidate.create({
        data: {
          jobId,
          entity: 'supplier_quote_line',
          sourceSystem: 'legacy_admin',
          sourceKey: `public.supplier_offer_lines:${TAG}-${n}`,
          payload: {
            supplierKey: `public.suppliers:${TAG}`,
            enquiryKey: `public.enquiries:${TAG}`,
            incoterm: 'EXW',
          },
          confidence: 'likely',
        },
      })
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      const recs = await t.importedRecord.findMany({
        where: { jobId },
        select: { recordType: true, recordId: true },
      })
      const ids = (type: string) => recs.filter((r) => r.recordType === type).map((r) => r.recordId)
      await t.supplierQuoteLine.deleteMany({ where: { id: { in: ids('supplier_quote_line') } } })
      await t.supplierQuote.deleteMany({ where: { id: { in: ids('supplier_quote') } } })
      const parts = await t.part.findMany({
        where: { partNoNorm: { startsWith: TAG } },
        select: { id: true },
      })
      await t.partEquivalence.deleteMany({
        where: {
          OR: [
            { partAId: { in: parts.map((p) => p.id) } },
            { partBId: { in: parts.map((p) => p.id) } },
          ],
        },
      })
      await t.partAlias.deleteMany({ where: { partId: { in: parts.map((p) => p.id) } } })
      await t.part.deleteMany({ where: { id: { in: parts.map((p) => p.id) } } })
      await t.importedRecord.deleteMany({ where: { jobId } })
      await t.importCandidate.deleteMany({ where: { jobId } })
      await t.importJob.deleteMany({ where: { id: jobId } })
      await t.enquiry.deleteMany({ where: { id: enquiryId } })
      await t.company.deleteMany({ where: { id: supplierId } })
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  const price = (
    n: number,
    printed: string,
    flags: unknown,
    confidence: 'sure' | 'likely' = 'likely'
  ) =>
    opsDb.importCandidate.create({
      data: {
        jobId,
        entity: 'part',
        sourceSystem: 'legacy_admin',
        sourceKey: `price:public.supplier_offer_lines:${TAG}-${n}`,
        payload: {
          norm: `${TAG}6316C3`,
          partNumber: `${TAG}-6316-C3`,
          description: 'Deep groove ball bearing',
          kind: 'supplier',
          currency: 'EUR',
          printed,
          value: '124.00',
          date: '2025-05-02',
          fxRate: '4.0123',
          aed: '497.53',
          from: `public.supplier_offer_lines:${TAG}-${n}`,
        },
        flags: flags as never,
        confidence,
      },
      select: { id: true },
    })

  it('a supplier price: historic confirmed line, printed kept, FX locked; the part and its alias', async () => {
    const c = await price(1, '124.00', { ask: [] }, 'sure')
    await cand.decideCandidate({ id: c.id, decision: { kind: 'accept' }, userId })
    const line = await opsDb.supplierQuoteLine.findFirstOrThrow({
      where: { offeredPartNo: `${TAG}-6316-C3` },
      select: {
        unitPrice: true,
        printedUnitPrice: true,
        quote: { select: { status: true, recordOrigin: true, fxRateToAed: true, currency: true } },
      },
    })
    expect(Number(line.unitPrice)).toBe(124)
    expect(line.printedUnitPrice).toBe('124.00')
    expect(line.quote).toMatchObject({
      status: 'confirmed',
      recordOrigin: 'legacy_admin',
      currency: 'EUR',
    })
    expect(Number(line.quote.fxRateToAed)).toBeCloseTo(4.0123)
    expect(await opsDb.partAlias.count({ where: { text: `${TAG}-6316-C3` } })).toBe(1)
  })

  it('a flagged decimal needs a printed reading; a typed value is refused', async () => {
    const c = await price(2, '1.240,00', {
      ask: ['decimal'],
      readings: [{ value: '1240.00', reading: 'decimal comma' }],
    })
    await expect(
      cand.decideCandidate({ id: c.id, decision: { kind: 'accept' }, userId })
    ).rejects.toThrow('Choose how the price reads')
    await expect(
      cand.decideCandidate({
        id: c.id,
        decision: { kind: 'accept', choice: { value: '124.00' } },
        userId,
      })
    ).rejects.toThrow('Choose how the price reads')
    await cand.decideCandidate({
      id: c.id,
      decision: { kind: 'accept', choice: { value: '1240.00' } },
      userId,
    })
    const line = await opsDb.supplierQuoteLine.findFirstOrThrow({
      where: { printedUnitPrice: '1.240,00' },
      select: { unitPrice: true },
    })
    expect(Number(line.unitPrice)).toBe(1240)
  })

  it('same part merges as an equivalence with the import as source', async () => {
    const c = await price(3, '120.00', { ask: ['same_part'], lookAlikeOf: `${TAG}-6316 C3X` })
    const r = await review.mergePartsAsEquivalent(c.id, `${TAG}-6316-C3`, `${TAG}-6316 C3X`, true)
    expect(r.merged).toBe(true)
    expect(
      await opsDb.partEquivalence.count({
        where: {
          source: 'import',
          relation: 'equivalent',
          partA: { partNoNorm: { startsWith: TAG } },
        },
      })
    ).toBe(1)
  })

  it('the summary counts what the job holds and what is left', async () => {
    const s = await importSummary(jobId)
    expect(s?.created.prices).toBe(2)
    expect(s?.created.parts).toBe(1)
    expect(s?.toReview.prices).toBe(1)
    expect(s?.undo.removable).toBeGreaterThanOrEqual(3)
  })
})
