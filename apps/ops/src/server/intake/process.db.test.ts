import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Website intake on the local database (S19-T03): outbox rows are written as postgres into
 * public.ops_intake_event (exactly as the storefront's transaction would) and processed as ops_app through the
 * inbox view.
 *
 *   - a website RFQ: one submission, a new client, an enquiry received via website_rfq, a website intake batch,
 *     the row consumed with the submission's id; processing it again changes nothing
 *   - event and sweep racing on one row: one submission, one enquiry
 *   - an invalid payload: rejected with the contract's summary, consumed
 *   - a test row: consumed, intake_monitor.lastTestOkAt, no records
 *   - spam: closed with its score and reasons; no enquiry
 *   - nothing to read: a new enquiry that asks #7 for part numbers
 *   - the same visitor again within 7 days: joins the open enquiry
 *   - a call-back then an RFQ minutes apart: one enquiry, the call-back attached, the earlier submission merged
 *   - a file over the upload cap and a file from an unknown bucket: refused and listed
 *   - health: an unconsumed row older than 10 minutes raises intake_not_reaching once; consuming it resolves it
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const h = vi.hoisted(() => ({ emitted: [] as Array<{ name: string; id?: string }> }))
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
  emitEventOrThrow: async (e: { name: string; id?: string }) => void h.emitted.push(e),
  emitEvent: async (e: { name: string; id?: string }) => (h.emitted.push(e), true),
}))

const { processIntakeEvent, splitAttachments, restoreSpamSubmission } = await import('./process')
const { dailyIntake } = await import('./inbox')
const { checkIntakeHealth } = await import('./health')

const TAG = `s19p${Date.now()}`
// A phone no other fixture has: a match on it is a real match.
const PHONE = `+97158${String(Date.now()).slice(-7)}`
const BUCKET = 'product-documents'

function payload(over: Record<string, unknown> = {}) {
  return {
    v: 1,
    kind: 'website_rfq',
    form: 'contact',
    contact: {
      name: 'Test Buyer',
      email: `buyer@${TAG}.example.test`,
      company: 'Sample Client LLC',
    },
    lines: [],
    message: 'Please quote 10 x 1/2in 2-wire hose assemblies, 1 m long, JIC female both ends.',
    page: { url: 'https://example.test/contact' },
    campaign: {},
    attachments: [],
    legacy: { table: 'rfqs', id: randomUUID(), code: 'RFQ-TEST' },
    ...over,
  }
}

describe.skipIf(!DB_URL)('website intake processing · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const events: string[] = []

  async function outbox(p: Record<string, unknown>, minutesAgo = 0): Promise<string> {
    const kind = p.kind === 'callback' ? 'callback' : 'website_rfq'
    const table = kind === 'callback' ? 'callback_leads' : 'rfqs'
    const rows = await su.$queryRawUnsafe<Array<{ id: string }>>(
      `INSERT INTO public.ops_intake_event ("kind", "sourceTable", "sourceId", "payload", "createdAt")
       VALUES ($1, $2, $3, $4::jsonb, now() - ($5 || ' minutes')::interval) RETURNING "id"::text`,
      kind,
      table,
      `${TAG}-${randomUUID()}`,
      JSON.stringify(p),
      String(minutesAgo)
    )
    events.push(rows[0]!.id)
    return rows[0]!.id
  }

  async function clean() {
    const emails = `%@${TAG}.example.test`
    // Superuser cleanup of this run's rows only; replica mode skips the append-only triggers and FK checks.
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      const enquiries = `SELECT e.id FROM ops.enquiry e JOIN ops.contact c ON c.id = e."contactId" WHERE c.email LIKE '${emails}'`
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" IN (${enquiries})`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.intake_batch WHERE "enquiryId" IN (${enquiries})`)
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry_line WHERE "enquiryId" IN (${enquiries})`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.website_submission WHERE "payload"->'contact'->>'email' LIKE '${emails}'`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.callback_request WHERE email LIKE '${emails}'`)
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id IN (${enquiries})`)
      const companies = `SELECT "companyId" FROM ops.contact WHERE email LIKE '${emails}'`
      await t.$executeRawUnsafe(`CREATE TEMP TABLE s19_companies ON COMMIT DROP AS ${companies}`)
      await t.$executeRawUnsafe(`DELETE FROM ops.contact WHERE email LIKE '${emails}'`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.company WHERE id IN (SELECT "companyId" FROM s19_companies)`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM public.ops_intake_event WHERE "sourceId" LIKE '${TAG}-%'`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.notification WHERE "dedupeKey" = 'intake'`)
      await t.$executeRawUnsafe(
        `UPDATE ops.intake_monitor SET health = 'live', since = NULL WHERE id = 1`
      )
    })
  }

  beforeAll(async () => {
    await clean()
    // Rows left by other runs would make the health check see an old backlog.
    await su.$executeRawUnsafe(
      `UPDATE public.ops_intake_event SET "consumedAt" = now(), "consumerRef" = 'stale' WHERE "consumedAt" IS NULL`
    )
  })

  afterAll(async () => {
    await clean()
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  const consumed = async (id: string) =>
    (
      await su.$queryRawUnsafe<Array<{ consumedAt: Date | null; consumerRef: string | null }>>(
        `SELECT "consumedAt", "consumerRef" FROM public.ops_intake_event WHERE id = $1::uuid`,
        id
      )
    )[0]

  it('records a website RFQ once: submission, new client, enquiry, intake batch, consumed', async () => {
    const id = await outbox(payload())
    const out = await processIntakeEvent(id, { buckets: [BUCKET] })
    expect(out.status).toBe('recorded')
    if (out.status !== 'recorded') return
    expect(out.match).toBe('New client')
    expect(out.decision).toBe('new')
    const f = out.followUp
    expect(f).toMatchObject({
      kind: 'website_rfq',
      enquiryCreated: true,
      acknowledge: true,
      askForLines: false,
    })
    expect(f.enquiryRef).toMatch(/^ENQ-\d{4}-\d{4}$/)
    expect(f.batchId).toBeTruthy()

    const sub = await opsDb.websiteSubmission.findUniqueOrThrow({
      where: { id: f.submissionId },
      select: { status: true, deliveryId: true, enquiryId: true, companyId: true, contactId: true },
    })
    expect(sub).toMatchObject({ status: 'enquiry_created', deliveryId: id, enquiryId: f.enquiryId })
    const e = await opsDb.enquiry.findUniqueOrThrow({
      where: { id: f.enquiryId! },
      select: { receivedVia: true, clientId: true, contactId: true, stage: true },
    })
    expect(e).toMatchObject({
      receivedVia: 'website_rfq',
      clientId: sub.companyId,
      contactId: sub.contactId,
      stage: 'new',
    })
    const company = await opsDb.company.findUniqueOrThrow({
      where: { id: sub.companyId! },
      select: { name: true, source: true, isClient: true, domains: true },
    })
    expect(company).toEqual({
      name: 'Sample Client LLC',
      source: 'website',
      isClient: true,
      domains: [`${TAG}.example.test`],
    })
    const batch = await opsDb.intakeBatch.findUniqueOrThrow({
      where: { id: f.batchId! },
      select: { source: true, enquiryId: true, status: true },
    })
    expect(batch).toEqual({ source: 'website', enquiryId: f.enquiryId, status: 'open' })
    expect(await consumed(id)).toMatchObject({ consumerRef: f.submissionId })

    // Again: nothing new.
    expect(await processIntakeEvent(id)).toEqual({
      status: 'already',
      submissionId: f.submissionId,
    })
    expect(await opsDb.websiteSubmission.count({ where: { deliveryId: id } })).toBe(1)
  })

  it('event and sweep racing on one row: one submission, one enquiry', async () => {
    const id = await outbox(
      payload({ contact: { name: 'Racer', email: `racer@${TAG}.example.test` } })
    )
    const [a, b] = await Promise.all([processIntakeEvent(id), processIntakeEvent(id)])
    expect([a.status, b.status].sort()).toEqual(['already', 'recorded'])
    expect(await opsDb.websiteSubmission.count({ where: { deliveryId: id } })).toBe(1)
    expect(
      await opsDb.enquiry.count({ where: { contact: { email: `racer@${TAG}.example.test` } } })
    ).toBe(1)
  })

  it('an invalid payload is rejected with the contract’s summary and consumed', async () => {
    const id = await outbox(payload({ contact: { name: '', email: 'not-an-email' } }))
    const out = await processIntakeEvent(id)
    expect(out.status).toBe('rejected')
    if (out.status !== 'rejected') return
    expect(out.error).toMatch(/contact\.(name|email)/)
    const sub = await opsDb.websiteSubmission.findUniqueOrThrow({
      where: { id: out.submissionId },
      select: { status: true, rejectReason: true },
    })
    expect(sub.status).toBe('rejected')
    expect(sub.rejectReason).toContain('contact.')
    expect((await consumed(id))?.consumedAt).toBeTruthy()
    await su.$executeRawUnsafe(
      `DELETE FROM ops.website_submission WHERE id = '${out.submissionId}'`
    )
  })

  it('a test row is consumed and recorded on the monitor, nothing else', async () => {
    const id = await outbox(payload({ test: true }))
    const before = new Date()
    expect(await processIntakeEvent(id)).toEqual({ status: 'test' })
    const m = await opsDb.intakeMonitor.findUniqueOrThrow({ where: { id: 1 } })
    expect(m.lastTestOkAt!.getTime()).toBeGreaterThanOrEqual(before.getTime() - 1_000)
    expect(await opsDb.websiteSubmission.count({ where: { deliveryId: id } })).toBe(0)
  })

  it('spam is closed with its score and reasons, with no enquiry', async () => {
    const id = await outbox(
      payload({
        contact: { name: 'Marketer', email: `seo@${TAG}.example.test` },
        message:
          'We get you on the first page of Google with SEO and backlinks: https://a.example https://b.example https://c.example',
      })
    )
    const out = await processIntakeEvent(id)
    expect(out.status).toBe('spam')
    if (out.status !== 'spam') return
    const sub = await opsDb.websiteSubmission.findUniqueOrThrow({
      where: { id: out.submissionId },
      select: { status: true, spamReason: true, enquiryId: true },
    })
    expect(sub.status).toBe('spam')
    expect(sub.enquiryId).toBeNull()
    expect(sub.spamReason).toMatch(/links in the message/)
  })

  it('nothing to read: a new enquiry with no batch that asks #7 for part numbers', async () => {
    const id = await outbox(
      payload({
        contact: { name: 'Quiet', email: `quiet@${TAG}.example.test` },
        message: undefined,
      })
    )
    const out = await processIntakeEvent(id)
    expect(out.status).toBe('recorded')
    if (out.status !== 'recorded') return
    expect(out.followUp).toMatchObject({ enquiryCreated: true, batchId: null, askForLines: true })
  })

  it('the same visitor again within 7 days joins the open enquiry', async () => {
    const email = `again@${TAG}.example.test`
    const first = await processIntakeEvent(
      await outbox(payload({ contact: { name: 'Again', email } }))
    )
    const second = await processIntakeEvent(
      await outbox(payload({ contact: { name: 'Again', email }, message: 'Also 4 x 3/4in.' }))
    )
    expect(first.status).toBe('recorded')
    expect(second.status).toBe('recorded')
    if (first.status !== 'recorded' || second.status !== 'recorded') return
    expect(second.decision).toBe('join_enquiry')
    expect(second.followUp.enquiryId).toBe(first.followUp.enquiryId)
    expect(second.followUp.enquiryCreated).toBe(false)
    const sub = await opsDb.websiteSubmission.findUniqueOrThrow({
      where: { id: second.submissionId },
      select: { status: true, duplicateOfEnquiryId: true },
    })
    expect(sub).toEqual({ status: 'merged', duplicateOfEnquiryId: first.followUp.enquiryId })
    expect(second.match).toBe('Known contact')
  })

  it('a call-back then an RFQ minutes apart are one enquiry', async () => {
    const email = `both@${TAG}.example.test`
    const cbId = await outbox(
      payload({
        kind: 'callback',
        form: 'callback',
        message: undefined,
        contact: { name: 'Caller', email, phoneE164: PHONE, phoneCountry: 'AE' },
        callback: {
          surface: 'D',
          trigger: 'exit',
          deskOpen: true,
          requestedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        },
        legacy: { table: 'callback_leads', id: randomUUID() },
      }),
      5
    )
    const cb = await processIntakeEvent(cbId)
    expect(cb.status).toBe('recorded')
    if (cb.status !== 'recorded') return
    expect(cb.followUp.callbackRequestId).toBeTruthy()
    const rfq = await processIntakeEvent(
      await outbox(payload({ contact: { name: 'Caller', email, phoneE164: PHONE } }))
    )
    expect(rfq.status).toBe('recorded')
    if (rfq.status !== 'recorded') return
    expect(rfq.decision).toBe('merge')
    expect(rfq.followUp.enquiryCreated).toBe(true)
    const callback = await opsDb.callbackRequest.findUniqueOrThrow({
      where: { id: cb.followUp.callbackRequestId! },
      select: { enquiryId: true, status: true },
    })
    expect(callback).toEqual({ enquiryId: rfq.followUp.enquiryId, status: 'new' })
    const earlier = await opsDb.websiteSubmission.findUniqueOrThrow({
      where: { id: cb.submissionId },
      select: { status: true, enquiryId: true },
    })
    expect(earlier).toEqual({ status: 'merged', enquiryId: rfq.followUp.enquiryId })
  })

  it('refuses a file over the upload cap and one from an unknown bucket, and lists both', async () => {
    const files = [
      {
        bucket: BUCKET,
        path: 'rfq-uploads/a/1.pdf',
        filename: 'drawing.pdf',
        size: 1_000,
        mime: 'application/pdf',
      },
      {
        bucket: BUCKET,
        path: 'rfq-uploads/a/2.zip',
        filename: 'drawings.zip',
        size: 48 * 1024 * 1024,
        mime: 'application/zip',
      },
      {
        bucket: 'elsewhere',
        path: 'x/3.pdf',
        filename: 'other.pdf',
        size: 10,
        mime: 'application/pdf',
      },
    ]
    expect(splitAttachments(files, [BUCKET], 20)).toEqual({
      accepted: [files[0]],
      refused: [
        { filename: 'drawings.zip', size: 48 * 1024 * 1024, why: '48 MB · over the 20 MB limit' },
        { filename: 'other.pdf', size: 10, why: 'not from the website’s upload store' },
      ],
    })
    const id = await outbox(
      payload({
        contact: { name: 'Files', email: `files@${TAG}.example.test` },
        attachments: files,
      })
    )
    const out = await processIntakeEvent(id, { buckets: [BUCKET] })
    expect(out.status).toBe('recorded')
    if (out.status !== 'recorded') return
    expect(out.followUp.attachments).toEqual([files[0]])
    const sub = await opsDb.websiteSubmission.findUniqueOrThrow({
      where: { id: out.submissionId },
      select: { attachmentsRefused: true },
    })
    expect(sub.attachmentsRefused).toHaveLength(2)
  })

  it('"Not spam" restores a closed submission and records it like a new one', async () => {
    const email = `misjudged@${TAG}.example.test`
    const id = await outbox(
      payload({
        contact: { name: 'Misjudged', email, company: 'Sample Client LLC' },
        message:
          'SEO for your site, backlinks, guest post: https://a.example https://b.example https://c.example',
      })
    )
    const out = await processIntakeEvent(id)
    expect(out.status).toBe('spam')
    if (out.status !== 'spam') return
    const owner = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    const f = await restoreSpamSubmission(out.submissionId, { id: owner })
    expect(f).toMatchObject({
      submissionId: out.submissionId,
      enquiryCreated: true,
      acknowledge: true,
    })
    const sub = await opsDb.websiteSubmission.findUniqueOrThrow({
      where: { id: out.submissionId },
      select: { status: true, spamReason: true, enquiryId: true },
    })
    expect(sub).toEqual({ status: 'enquiry_created', spamReason: null, enquiryId: f.enquiryId })
    await expect(restoreSpamSubmission(out.submissionId, { id: owner })).rejects.toThrow(
      'not in spam'
    )
  })

  it('the dark-run monitor counts written, recorded and waiting per day', async () => {
    const before = (await dailyIntake(1))[0] ?? { written: 0, recorded: 0, waiting: 0 }
    const a = await outbox(
      payload({ contact: { name: 'Mon A', email: `mona@${TAG}.example.test` } })
    )
    await outbox(payload({ contact: { name: 'Mon B', email: `monb@${TAG}.example.test` } }))
    await processIntakeEvent(a)
    const after = (await dailyIntake(1))[0]!
    expect(after.written - before.written).toBe(2)
    expect(after.recorded - before.recorded).toBe(1)
    expect(after.waiting - before.waiting).toBe(1)
    expect(after.slowestSeconds).not.toBeNull()
    // Leave nothing waiting for the health test below.
    await su.$executeRawUnsafe(
      `UPDATE public.ops_intake_event SET "consumedAt" = now(), "consumerRef" = 'test' WHERE "sourceId" LIKE '${TAG}-%' AND "consumedAt" IS NULL`
    )
  })

  it('health: an unconsumed row past 10 minutes raises one notice; consuming it resolves it', async () => {
    const id = await outbox(
      payload({ contact: { name: 'Late', email: `late@${TAG}.example.test` } }),
      15
    )
    const first = await checkIntakeHealth()
    expect(first).toMatchObject({ state: 'not_reaching', changed: true })
    const again = await checkIntakeHealth()
    expect(again).toMatchObject({ state: 'not_reaching', changed: false })
    const open = await opsDb.notification.count({
      where: { dedupeKey: 'intake', resolvedAt: null, event: 'intake_not_reaching' },
    })
    const owners = await opsDb.user.count({
      where: { status: 'active', role: { in: ['owner', 'helper'] } },
    })
    expect(open).toBe(owners)
    expect((await opsDb.intakeMonitor.findUniqueOrThrow({ where: { id: 1 } })).health).toBe(
      'not_reaching'
    )

    expect((await processIntakeEvent(id)).status).toBe('recorded')
    expect(await checkIntakeHealth()).toMatchObject({ state: 'live', changed: true })
    expect(
      await opsDb.notification.count({ where: { dedupeKey: 'intake', resolvedAt: null } })
    ).toBe(0)
  })
})
