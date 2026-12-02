import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'
import { memoryStorage } from './testing/memory-storage'

/**
 * After a website RFQ is recorded (S19-T03), on the local database:
 *   - fill: the message becomes a paste file and an allowed PDF is copied from the website bucket into
 *     ops-uploads at website/<submission>/…, each queued for capture once (a retried step adds nothing); a file
 *     that cannot be read is listed as refused
 *   - settle: Sure/Likely lines with a quantity join the enquiry, an Unsure one asks resolve_extracted_line, the
 *     quick read is requested; the batch is claimed so a second settle does nothing
 *   - settle with nothing read on an enquiry with no lines: #7 asks for part numbers (nolines:)
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const h = vi.hoisted(() => ({
  emitted: [] as Array<{ name: string; id?: string; data: Record<string, unknown> }>,
}))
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
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string; id?: string; data: Record<string, unknown> }) =>
    void h.emitted.push(e),
  emitEvent: async (e: { name: string; id?: string; data: Record<string, unknown> }) => (
    h.emitted.push(e),
    true
  ),
}))
const mem = memoryStorage()
vi.mock('../storage/storage', () => ({
  getStorage: () => mem.storage,
  usesLocalStorage: () => true,
}))

const { processIntakeEvent } = await import('./process')
const { fillBatch, settleWebsiteBatch, requestFollowUps } = await import('./follow-up')

const TAG = `s19f${Date.now()}`
const BUCKET = 'product-documents'
const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')

describe.skipIf(!DB_URL)('website follow-up · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })

  async function outbox(p: Record<string, unknown>): Promise<string> {
    const rows = await su.$queryRawUnsafe<Array<{ id: string }>>(
      `INSERT INTO public.ops_intake_event ("kind", "sourceTable", "sourceId", "payload")
       VALUES ('website_rfq', 'rfqs', $1, $2::jsonb) RETURNING "id"::text`,
      `${TAG}-${randomUUID()}`,
      JSON.stringify(p)
    )
    return rows[0]!.id
  }

  const payload = (email: string, over: Record<string, unknown> = {}) => ({
    v: 1,
    kind: 'website_rfq',
    form: 'manufacturing',
    contact: { name: 'Test Buyer', email, company: 'Sample Client LLC' },
    lines: [],
    message: 'Machined adaptor to the attached drawing, 25 off.',
    page: {},
    campaign: {},
    attachments: [],
    legacy: { table: 'rfqs', id: randomUUID() },
    ...over,
  })

  async function clean() {
    const emails = `%@${TAG}.example.test`
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      const enquiries = `SELECT e.id FROM ops.enquiry e JOIN ops.contact c ON c.id = e."contactId" WHERE c.email LIKE '${emails}'`
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" IN (${enquiries})`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.stored_file WHERE id IN (SELECT "storedFileId" FROM ops.intake_file WHERE "batchId" IN (SELECT id FROM ops.intake_batch WHERE "enquiryId" IN (${enquiries})))`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.intake_batch WHERE "enquiryId" IN (${enquiries})`)
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry_line WHERE "enquiryId" IN (${enquiries})`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.website_submission WHERE "payload"->'contact'->>'email' LIKE '${emails}'`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id IN (${enquiries})`)
      await t.$executeRawUnsafe(
        `CREATE TEMP TABLE s19f_companies ON COMMIT DROP AS SELECT "companyId" FROM ops.contact WHERE email LIKE '${emails}'`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.contact WHERE email LIKE '${emails}'`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.company WHERE id IN (SELECT "companyId" FROM s19f_companies)`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM public.ops_intake_event WHERE "sourceId" LIKE '${TAG}-%'`
      )
    })
  }

  beforeAll(clean)

  afterAll(async () => {
    await clean()
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('fills the batch, settles lines into the enquiry, and asks for the rest', async () => {
    mem.putSource(BUCKET, 'rfq-uploads/x/drawing.pdf', PDF)
    const attachments = [
      {
        bucket: BUCKET,
        path: 'rfq-uploads/x/drawing.pdf',
        filename: 'drawing.pdf',
        size: PDF.length,
        mime: 'application/pdf',
      },
      {
        bucket: BUCKET,
        path: 'rfq-uploads/x/gone.pdf',
        filename: 'gone.pdf',
        size: 10,
        mime: 'application/pdf',
      },
    ]
    const out = await processIntakeEvent(
      await outbox(payload(`fill@${TAG}.example.test`, { attachments })),
      { buckets: [BUCKET] }
    )
    expect(out.status).toBe('recorded')
    if (out.status !== 'recorded') return
    const f = out.followUp

    h.emitted.length = 0
    expect(await fillBatch(f)).toEqual({ queued: 2, refused: 1 })
    // A retried step adds nothing.
    expect(await fillBatch(f)).toEqual({ queued: 0, refused: 1 })
    const files = await opsDb.intakeFile.findMany({
      where: { batchId: f.batchId! },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        kind: true,
        filename: true,
        storedFile: { select: { path: true, bucket: true } },
      },
    })
    expect(files.map((x) => [x.kind, x.filename])).toEqual([
      ['paste', 'Website form message'],
      ['pdf', 'drawing.pdf'],
    ])
    expect(files[1]!.storedFile!.path).toMatch(
      new RegExp(`^website/${f.submissionId}/[0-9a-f-]{36}\\.pdf$`)
    )
    expect(h.emitted.filter((e) => e.name === 'ops/document.capture.requested')).toHaveLength(2)
    const sub = await opsDb.websiteSubmission.findUniqueOrThrow({
      where: { id: f.submissionId },
      select: { attachmentsRefused: true },
    })
    expect(sub.attachmentsRefused).toEqual([
      { filename: 'gone.pdf', size: 10, why: 'could not be read from the website' },
    ])

    // Not settled while a file is still queued.
    expect(await settleWebsiteBatch(f.batchId!)).toBeNull()

    // #5 read the files: one Sure line with a quantity, one Unsure.
    await opsDb.intakeFile.updateMany({ where: { batchId: f.batchId! }, data: { status: 'ready' } })
    await opsDb.intakeLineCandidate.createMany({
      data: [
        {
          batchId: f.batchId!,
          fileId: files[0]!.id,
          ord: 1,
          description: 'Machined adaptor to drawing',
          qty: 25,
          uom: 'EA',
          confidence: 'sure',
        },
        {
          batchId: f.batchId!,
          fileId: files[1]!.id,
          ord: 2,
          description: 'Seal kit?',
          confidence: 'unsure',
        },
      ],
    })
    h.emitted.length = 0
    expect(await settleWebsiteBatch(f.batchId!)).toEqual({ lines: 1, unsure: 1, asked: false })
    const lines = await opsDb.enquiryLine.findMany({
      where: { enquiryId: f.enquiryId! },
      select: { no: true, description: true, qty: true, extractionConfidence: true },
    })
    expect(lines.map((l) => [l.no, l.description, Number(l.qty), l.extractionConfidence])).toEqual([
      [1, 'Machined adaptor to drawing', 25, 'sure'],
    ])
    const asked = h.emitted.map((e) => String(e.data.actionKey))
    expect(asked).toEqual(['resolve_extracted_line', 'qualify_enquiry'])
    expect(await settleWebsiteBatch(f.batchId!)).toBeNull()

    // The acknowledgement is always requested; the dark run decides inside the action.
    h.emitted.length = 0
    await requestFollowUps(f)
    expect(h.emitted.map((e) => [e.data.actionKey, e.data.subjectType])).toEqual([
      ['ack_website', 'enquiry'],
    ])
  })

  it('a batch where nothing could be read asks #7 for part numbers', async () => {
    const out = await processIntakeEvent(
      await outbox(
        payload(`empty@${TAG}.example.test`, {
          message: undefined,
          attachments: [
            {
              bucket: BUCKET,
              path: 'rfq-uploads/x/missing.pdf',
              filename: 'missing.pdf',
              size: 10,
              mime: 'application/pdf',
            },
          ],
        })
      ),
      { buckets: [BUCKET] }
    )
    expect(out.status).toBe('recorded')
    if (out.status !== 'recorded') return
    h.emitted.length = 0
    expect(await fillBatch(out.followUp)).toEqual({ queued: 0, refused: 1 })
    const keys = h.emitted.map((e) => [e.data.actionKey, e.data.sourceVersion])
    expect(keys[0]).toEqual(['ask_client_questions', `nolines:${out.followUp.batchId}`])
    expect(keys[1]?.[0]).toBe('qualify_enquiry')
  })
})
