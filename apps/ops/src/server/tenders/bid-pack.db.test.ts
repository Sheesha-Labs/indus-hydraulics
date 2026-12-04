import { unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NEUTRAL_LETTERHEAD } from '@indus/ops-core/src/document/__fixtures__/kinds'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl, memoryStorage } from '../mail-send/testing/fixture'

/**
 * The bid pack on the local database (S32-T05): items derived and kept; a build renders the compliance statement,
 * merges the PDFs (empty Author and Producer), ZIPs the files and stores them; a file that names a supplier fails
 * the build with the finding; the incomplete-pack rule decides a download; recording the submission is the
 * Owner's and moves the tender and the enquiry; a loss closes the enquiry as lost.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit-batch', () => ({ emitEvents: async () => 0 }))
vi.mock('../documents/assets', () => ({
  loadLetterhead: async () => ({ letterhead: NEUTRAL_LETTERHEAD, assets: {} }),
}))

const storage = await import('../storage/storage')
const pack = await import('./bid-pack')
const build = await import('./bid-pack-build')
const sub = await import('./submission')

describe.skipIf(!DB_URL)('bid pack · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const objects = new Map<string, Uint8Array>()
  const owner = { id: '', role: 'owner' as const }
  const helper = { id: '', role: 'helper' as const }
  const ids = { buyer: '', supplier: '', enquiry: '', tender: '', badFile: '', badDoc: '' }

  async function pdf(text: string, author = ''): Promise<Uint8Array> {
    const d = await PDFDocument.create()
    d.addPage([300, 200]).drawText(text, { x: 20, y: 150, size: 10 })
    if (author) d.setAuthor(author)
    return d.save()
  }

  beforeAll(async () => {
    storage.setStorageForTests(memoryStorage(objects))
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    helper.id = (await opsDb.user.findFirst({ where: { role: 'helper' } }))?.id ?? owner.id
    ids.buyer = (
      await opsDb.company.create({ data: { name: `Sample Buyer Co ${stamp}`, isClient: true } })
    ).id
    ids.supplier = (
      await opsDb.company.create({
        data: { name: `Sample Supplier GmbH ${stamp}`, isSupplier: true },
      })
    ).id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2099-${stamp}1`,
          title: 'Bid pack fixture',
          clientId: ids.buyer,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'pricing',
          isTender: true,
          lines: { create: { no: 1, description: 'Ball bearing 6316 C3', qty: '40' } },
        },
      })
    ).id
    ids.tender = (
      await opsDb.tender.create({
        data: {
          enquiryId: ids.enquiry,
          tenderRef: `TND/TEST/${stamp}`,
          buyerCompanyId: ids.buyer,
          closingAt: new Date(Date.now() + 9 * 86_400_000),
        },
      })
    ).id
    // The supplier is on the enquiry's deny list through an RFQ.
    await opsDb.supplierRfq.create({
      data: {
        ref: `IH-RFQ-9916-P${stamp}`,
        enquiryId: ids.enquiry,
        status: 'sent',
        recipients: { create: { supplierId: ids.supplier, status: 'sent', sentAt: new Date() } },
      },
    })
    for (const [i, [category, text, evidenceKind, status]] of (
      [
        ['commercial', 'Bid validity 90 days', 'bid_pack', 'ready'],
        ['form', 'Form F-3 · Bidder declaration', 'signed_by_owner', 'missing'],
      ] as const
    ).entries())
      await opsDb.tenderRequirement.create({
        data: { tenderId: ids.tender, category, text, evidenceKind, status, position: i + 1 },
      })
  })

  afterAll(async () => {
    storage.setStorageForTests(null)
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.bid_pack_build WHERE "tenderId" = $1::uuid`,
        ids.tender
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.document_version WHERE "documentId" IN (SELECT id FROM ops.document WHERE "enquiryId" = $1::uuid)`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.document WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.stored_file WHERE path LIKE $1`,
        `tenders/${ids.tender}/%`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.stored_file WHERE id = $1::uuid`, ids.badFile)
      await t.$executeRawUnsafe(`DELETE FROM ops.task WHERE "enquiryId" = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_rfq_recipient WHERE "rfqId" IN (SELECT id FROM ops.supplier_rfq WHERE "enquiryId" = $1::uuid)`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_rfq WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.tender WHERE id = $1::uuid`, ids.tender)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.enquiry_line WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.search_document WHERE "recordId" = ANY($1::uuid[])`,
        [ids.enquiry, ids.buyer, ids.supplier]
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = ANY($1::uuid[])`, [
        ids.buyer,
        ids.supplier,
      ])
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('derives and keeps the items', async () => {
    const d = await opsDb.$transaction((tx) => pack.refreshItems(tx, ids.tender))
    expect(d.map((i) => [i.kind, i.status])).toEqual([
      ['priced_schedule', 'missing'],
      ['compliance_statement', 'ready'],
      ['form', 'missing'],
    ])
    expect(await opsDb.bidPackItem.count({ where: { tenderId: ids.tender } })).toBe(3)
  })

  it('builds: compliance statement, merged PDF with empty Author, ZIP', async () => {
    const { buildId, version } = await build.startBuild(ids.tender, owner.id)
    expect(version).toBe(1)
    const g = await build.renderPackDocuments(buildId)
    expect(g.compliance).toBeTruthy()
    expect(g.scheduleMissing).toMatch(/schedule|pricing/i)
    const r = await build.assemblePack(buildId, g)
    expect(r).toEqual({ status: 'done', findings: [] })
    const b = await opsDb.bidPackBuild.findUniqueOrThrow({ where: { id: buildId } })
    expect(b.status).toBe('done')
    const pdfRow = await opsDb.storedFile.findUniqueOrThrow({ where: { id: b.pdfFileId! } })
    const merged = await PDFDocument.load(objects.get(`${pdfRow.bucket}/${pdfRow.path}`)!)
    expect(merged.getAuthor() ?? '').toBe('')
    expect(merged.getPageCount()).toBeGreaterThan(0)
    const zipRow = await opsDb.storedFile.findUniqueOrThrow({ where: { id: b.zipFileId! } })
    const entries = Object.keys(unzipSync(objects.get(`${zipRow.bucket}/${zipRow.path}`)!))
    expect(entries).toContain('Bid pack.pdf')
    expect(entries).toContain('Compliance statement/Compliance statement.pdf')
  })

  it('a file that names a supplier fails the build with the finding', async () => {
    const bytes = await pdf('Datasheet', `Sample Supplier GmbH ${stamp}`)
    const key = `tender/${ids.enquiry}/bad-${stamp}.pdf`
    objects.set(`ops-uploads/${key}`, bytes)
    ids.badFile = (
      await opsDb.storedFile.create({
        data: {
          bucket: 'ops-uploads',
          path: key,
          filename: 'Datasheet.pdf',
          mimeType: 'application/pdf',
          sizeBytes: bytes.length,
          sha256: stamp.padEnd(64, '2'),
          source: 'upload',
        },
      })
    ).id
    ids.badDoc = (
      await opsDb.document.create({
        data: {
          kind: 'other',
          direction: 'received',
          status: 'received',
          enquiryId: ids.enquiry,
          versions: { create: { version: 1, fileId: ids.badFile, createdByKind: 'user' } },
        },
      })
    ).id
    const form = await opsDb.bidPackItem.findFirstOrThrow({
      where: { tenderId: ids.tender, kind: 'form' },
    })
    await opsDb.$transaction((tx) => pack.attachToItem(tx, form.id, ids.badDoc))
    const { buildId } = await build.startBuild(ids.tender, owner.id)
    const r = await build.assemblePack(buildId, await build.renderPackDocuments(buildId))
    expect(r.status).toBe('failed')
    expect(r.findings[0]).toMatchObject({ file: 'Datasheet.pdf' })
    expect((await opsDb.bidPackBuild.findUniqueOrThrow({ where: { id: buildId } })).error).toMatch(
      /Contains a supplier identifier · Datasheet\.pdf/
    )
    await opsDb.bidPackItem.update({
      where: { id: form.id },
      data: { documentIds: [], status: 'missing' },
    })
  })

  it('the incomplete-pack rule decides a download', async () => {
    await su.$executeRawUnsafe(
      `UPDATE ops.bid_pack_build SET status = 'done' WHERE "tenderId" = $1::uuid AND version = 1`,
      ids.tender
    )
    const warn = await sub.downloadBidPack(ids.tender, 'pdf', false)
    expect(warn.url).toBeNull()
    expect(warn.confirmText).toMatch(/not complete/)
    expect((await sub.downloadBidPack(ids.tender, 'pdf', true)).url).toMatch(/^\/api\/files\//)
  })

  it('recording the submission is the Owner’s; it moves the tender and the enquiry', async () => {
    const t = await opsDb.tender.findUniqueOrThrow({ where: { id: ids.tender } })
    const input = {
      method: 'portal' as const,
      submittedAt: new Date(),
      receiptRef: 'RCPT-1',
      receiptFileId: null,
      version: t.version,
    }
    await expect(sub.recordSubmission(ids.tender, input, helper)).rejects.toThrow(/Only the Owner/)
    await sub.recordSubmission(ids.tender, input, owner)
    const after = await opsDb.tender.findUniqueOrThrow({ where: { id: ids.tender } })
    expect(after).toMatchObject({
      status: 'submitted',
      submittedVia: 'portal',
      submissionReceiptRef: 'RCPT-1',
    })
    expect((await opsDb.enquiry.findUniqueOrThrow({ where: { id: ids.enquiry } })).stage).toBe(
      'quoted'
    )
  })

  it('a loss closes the enquiry as lost with the reason', async () => {
    const t = await opsDb.tender.findUniqueOrThrow({ where: { id: ids.tender } })
    await expect(
      sub.setTenderOutcome(ids.tender, { status: 'not_awarded', version: t.version }, helper)
    ).rejects.toThrow(/Only the Owner/)
    await sub.setTenderOutcome(
      ids.tender,
      { status: 'under_evaluation', version: t.version },
      helper
    )
    const t2 = await opsDb.tender.findUniqueOrThrow({ where: { id: ids.tender } })
    await sub.setTenderOutcome(
      ids.tender,
      {
        status: 'not_awarded',
        lostReason: 'price',
        winningPrice: '1000',
        winningCurrency: 'AED',
        version: t2.version,
      },
      owner
    )
    const e = await opsDb.enquiry.findUniqueOrThrow({ where: { id: ids.enquiry } })
    expect(e).toMatchObject({ stage: 'lost', lostReason: 'price', lostWinningCcy: 'AED' })
  })
})
