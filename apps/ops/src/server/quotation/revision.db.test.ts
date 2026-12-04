import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S23-T02 on the local database: a revision keeps its base and takes INDUS/Q<base>-R<n> in issued_number (a clash
 * refuses; release gives it back for the same revision), its document prints "Changes from R1", and once it has
 * left the quotation it replaces is Superseded with its follow-up cards stopped.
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

const { allocateRevision } = await import('../numbering/revision')
const { release } = await import('../numbering/allocate')
const { onQuotationOutboundSettled } = await import('./send')
const { revisionMetaFor } = await import('./revise')

describe.skipIf(!DB_URL)('quotation revision · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const base = Number(`8${stamp}`)
  const ids = { enquiry: '', r1: '', r2: '', other: '', action: '' }

  beforeAll(async () => {
    const client = await opsDb.company.findFirstOrThrow({ select: { id: true } })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2099-6${stamp}`,
          title: 'Revision numbering fixture',
          clientId: client.id,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'pricing',
        },
        select: { id: true },
      })
    ).id
    const line = (over: Partial<Prisma.QuotationLineCreateWithoutQuotationInput>) => ({
      position: 1,
      lineNo: 1,
      description: 'Trim set 2 inch',
      qty: new Prisma.Decimal(8),
      uom: 'EA',
      rate: new Prisma.Decimal(3940),
      ...over,
    })
    const mk = (data: Prisma.QuotationUncheckedCreateInput) =>
      opsDb.quotation.create({ data, select: { id: true } }).then((q) => q.id)
    ids.r1 = await mk({
      enquiryId: ids.enquiry,
      baseNumber: base,
      number: `INDUS/Q${base}`,
      currency: 'USD',
      vatTreatment: 'export_zero_rated',
      status: 'sent',
      sentAt: new Date(),
      quotationDate: new Date('2026-11-12T00:00:00Z'),
      total: new Prisma.Decimal(31520),
      lines: { create: [line({})] },
    })
    ids.r2 = await mk({
      enquiryId: ids.enquiry,
      kind: 'revision',
      supersedesId: ids.r1,
      baseNumber: base,
      revision: 2,
      currency: 'USD',
      vatTreatment: 'export_zero_rated',
      status: 'approved',
      printChangesNote: true,
      total: new Prisma.Decimal(39400),
      lines: { create: [line({ qty: new Prisma.Decimal(10) })] },
    })
    // Another draft that would claim the same number (the database allows one R2 per base, so no base here).
    ids.other = await mk({
      enquiryId: ids.enquiry,
      kind: 'revision',
      revision: 3,
      currency: 'USD',
      vatTreatment: 'export_zero_rated',
      status: 'draft',
    })
    ids.action = (await opsDb.assistantAction.findFirstOrThrow({ select: { id: true } })).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.issued_number WHERE "sequenceKey" = 'quotation' AND scope = $1`,
        `rev:${base}`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.quotation_line WHERE "quotationId" IN (SELECT id FROM ops.quotation WHERE "enquiryId" = $1::uuid)`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `UPDATE ops.quotation SET "supersedesId" = NULL WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.quotation WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('allocates INDUS/Q<base>-R2 once; another revision cannot take it; release gives it back', async () => {
    const n = await opsDb.$transaction((tx) =>
      allocateRevision(tx, { base, revision: 2, quotationId: ids.r2 })
    )
    expect(n.formatted).toBe(`INDUS/Q${base}-R2`)
    await expect(
      opsDb.$transaction((tx) =>
        allocateRevision(tx, { base, revision: 2, quotationId: ids.other })
      )
    ).rejects.toThrow(/already issued/)
    // Approval retried for the same quotation keeps its number.
    await opsDb.$transaction((tx) =>
      allocateRevision(tx, { base, revision: 2, quotationId: ids.r2 })
    )
    await opsDb.$transaction((tx) =>
      release(tx, 'quotation', n.formatted, { outboundStatus: 'cancelled' })
    )
    const again = await opsDb.$transaction((tx) =>
      allocateRevision(tx, { base, revision: 2, quotationId: ids.other })
    )
    expect(again.formatted).toBe(n.formatted)
    await opsDb.$transaction((tx) =>
      release(tx, 'quotation', n.formatted, { outboundStatus: 'cancelled' })
    )
    await opsDb.$transaction((tx) =>
      allocateRevision(tx, { base, revision: 2, quotationId: ids.r2 })
    )
    await opsDb.quotation.update({ where: { id: ids.r2 }, data: { number: n.formatted } })
  })

  it('computes the changes from R1', async () => {
    const m = (await revisionMetaFor(ids.r2))!
    expect(m.title).toBe('Revision 2 — supersedes R1 dated 2026-11-12')
    expect(m.changes.map((c) => c.text)).toEqual([
      'Line 1 quantity 8 → 10 EA',
      'Total USD 31,520.00 → 39,400.00',
    ])
  })

  it('supersedes R1 once R2 has left', async () => {
    const events = await opsDb.$transaction((tx) =>
      onQuotationOutboundSettled(
        tx,
        { outboundId: crypto.randomUUID(), status: 'sent', subjectId: ids.r2, sentAt: new Date() },
        ids.action
      )
    )
    expect(events.map((e) => e.name)).toContain('ops/quotation.sent')
    const [r1, r2] = await Promise.all([
      opsDb.quotation.findUniqueOrThrow({ where: { id: ids.r1 }, select: { status: true } }),
      opsDb.quotation.findUniqueOrThrow({ where: { id: ids.r2 }, select: { status: true } }),
    ])
    expect(r1.status).toBe('superseded')
    expect(r2.status).toBe('sent')
  })
})
