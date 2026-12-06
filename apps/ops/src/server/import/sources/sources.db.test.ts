import { randomUUID } from 'node:crypto'
import type { BatchResultItem } from '@indus/ops-ai'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  buildQueueWorld,
  cleanQueue,
  localDatabaseUrl,
  memoryStorage,
  type QueueWorld,
} from '../../mail-send/testing/fixture'

/**
 * S20-T02b on the local database: one synthetic job over every source, with Zoho and Batches faked.
 *   mail        3 client threads (a won enquiry with INDUS/Q sent and a PO; a request from a personal address; a
 *               newsletter skipped by a sender rule) and 1 supplier thread
 *   old admin   1 account + contact, 1 supplier + contact, 1 enquiry + 2 lines, 2 quotes (one a revision), 1 supplier
 *               offer line, 1 call-back, read from a stub schema
 *   Zoho        1 contact, 2 estimates (one INDUS/Q with lines, one not), 1 invoice naming the INDUS/Q
 *   files       1 dropped tracker naming an INDUS/Q
 * Then: candidate counts by entity, the numbering evidence per source, Zoho disconnected pausing only its stage,
 * and the never-import list matched before a full fetch.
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
vi.mock('../../notify/raise', () => ({ raiseNotification: async () => ({ created: 1 }) }))

const { opsDb, PrismaClient } = await import('@indus/ops-db')
const su = new PrismaClient({ datasourceUrl: SUPER })
const svc = await import('../service')
const stages = await import('../stages')
const sources = await import('./index')
const mail = await import('./mail')
const legacy = await import('./legacy-admin')
const zoho = await import('./zoho')
const { setStorageForTests } = await import('../../storage/storage')
const { exclusionReason } = await import('../../gmail/backfill')
const batches = await import('../batches')
const P1 = await import('../../assistant/prompts/import-classify.v1')
const P2 = await import('../../assistant/prompts/import-company.v1')
const { ZohoError } = await import('../../zoho/types')

const TAG = `src${Date.now()}`
const SCHEMA = `legacy_${TAG}`
const N = (n: number) => `INDUS/Q${99_000_000 + n}`

describe.skipIf(!DB_URL)('history import sources · local database', () => {
  let world: QueueWorld
  let jobId: string
  const objects = new Map<string, Uint8Array>()

  beforeAll(async () => {
    world = await buildQueueWorld(opsDb, TAG)
    mail.mailSource.only = [world.salesId, world.purchaseId]
    mail.mailBatches.transport = () => null
    mail.mailFetch.settledMs = 0
    legacy.legacyOpts.url = SUPER
    legacy.legacyOpts.schema = SCHEMA
    setStorageForTests(memoryStorage(objects))
    const userId = world.ownerId

    // Old admin: a stub schema with the columns the reader selects.
    await su.$executeRawUnsafe(`CREATE SCHEMA ${SCHEMA}`)
    for (const sql of [
      `CREATE TABLE ${SCHEMA}.accounts ("id" text PRIMARY KEY, "code" text, "legalName" text, "displayName" text, "region" text, "taxId" text, "createdAt" timestamptz, "updatedAt" timestamptz)`,
      `CREATE TABLE ${SCHEMA}.account_contacts ("id" text PRIMARY KEY, "accountId" text, "email" text, "firstName" text, "lastName" text, "phone" text, "role" text, "isActive" boolean)`,
      `CREATE TABLE ${SCHEMA}.enquiries ("id" text PRIMARY KEY, "code" text, "title" text, "bidNo" text, "sourceRef" text, "status" text, "accountId" text, "createdAt" timestamptz)`,
      `CREATE TABLE ${SCHEMA}.enquiry_lines ("id" text PRIMARY KEY, "enquiryId" text, "position" int, "description" text, "partNumber" text, "qty" numeric, "unit" text)`,
      `CREATE TABLE ${SCHEMA}.rfqs ("id" text PRIMARY KEY, "code" text, "accountId" text, "subject" text, "status" text, "currency" text, "submittedAt" timestamptz, "createdAt" timestamptz)`,
      `CREATE TABLE ${SCHEMA}.rfq_lines ("id" text PRIMARY KEY, "rfqId" text, "productId" text, "requestedQty" int, "position" int)`,
      `CREATE TABLE ${SCHEMA}.quotes ("id" text PRIMARY KEY, "code" text, "enquiryId" text, "rfqId" text, "revision" int, "total" numeric, "currency" text, "sentAt" timestamptz, "acceptedAt" timestamptz, "declinedAt" timestamptz, "expiresAt" timestamptz, "pdfMediaId" text)`,
      `CREATE TABLE ${SCHEMA}.quote_lines ("id" text PRIMARY KEY, "quoteId" text, "position" int, "description" text, "qty" numeric, "unitPrice" numeric)`,
      `CREATE TABLE ${SCHEMA}.suppliers ("id" text PRIMARY KEY, "name" text, "domain" text, "website" text, "country" text, "kind" text, "status" text, "createdAt" timestamptz, "updatedAt" timestamptz)`,
      `CREATE TABLE ${SCHEMA}.supplier_contacts ("id" text PRIMARY KEY, "supplierId" text, "name" text, "role" text, "email" text, "phone" text, "evidenceUrl" text, "verifiedAt" timestamptz)`,
      `CREATE TABLE ${SCHEMA}.supplier_offers ("id" text PRIMARY KEY, "enquiryId" text, "supplierId" text, "supplierName" text, "currency" text, "incoterm" text, "decimalConvention" text, "receivedAt" timestamptz)`,
      `CREATE TABLE ${SCHEMA}.supplier_offer_lines ("id" text PRIMARY KEY, "offerId" text, "enquiryLineId" text, "position" int, "description" text, "unitPrice" numeric, "qty" numeric, "moq" numeric, "leadTimeDays" int, "sourceQuote" text)`,
      `CREATE TABLE ${SCHEMA}.callback_leads ("id" text PRIMARY KEY, "createdAt" timestamptz, "name" text, "email" text, "phoneE164" text, "category" text, "description" text, "status" text)`,
      `CREATE TABLE ${SCHEMA}.counters ("scope" text, "year" int, "value" int)`,
      `CREATE TABLE ${SCHEMA}.media ("id" text PRIMARY KEY, "storagePath" text, "mimeType" text, "bytes" int, "originalFilename" text)`,
      `CREATE TABLE ${SCHEMA}.products ("id" text PRIMARY KEY, "sku" text, "title" text)`,
      `INSERT INTO ${SCHEMA}.accounts VALUES ('a1', 'ACC-1', 'Sample Client LLC', 'Sample Client', null, null, now(), now())`,
      `INSERT INTO ${SCHEMA}.account_contacts VALUES ('ac1', 'a1', 'buyer@${TAG}.client.example', 'Test', 'Buyer', null, null, true)`,
      `INSERT INTO ${SCHEMA}.enquiries VALUES ('e1', 'ENQ-1', 'Hoses', 'PR-1', null, 'won', 'a1', now())`,
      `INSERT INTO ${SCHEMA}.enquiry_lines VALUES ('el1', 'e1', 1, 'Hose assembly', 'HP-100', 10, 'EA'), ('el2', 'e1', 2, 'Gauge', null, 2, 'EA')`,
      `INSERT INTO ${SCHEMA}.quotes VALUES ('q1', '${N(400)}', 'e1', null, 1, 1000, 'AED', now(), now(), null, null, null), ('q2', '${N(410)}-R2', 'e1', null, 2, 900, 'AED', now(), null, null, null, null)`,
      `INSERT INTO ${SCHEMA}.quote_lines VALUES ('ql1', 'q1', 1, 'Hose assembly HP-100', 10, 100)`,
      `INSERT INTO ${SCHEMA}.suppliers VALUES ('s1', 'Example Valve Co', '${TAG}.valve.example', null, 'IT', 'manufacturer', 'active', now(), now())`,
      `INSERT INTO ${SCHEMA}.supplier_contacts VALUES ('sc1', 's1', 'Sales', null, 'sales@${TAG}.valve.example', null, 'https://valve.example/contact', null)`,
      `INSERT INTO ${SCHEMA}.supplier_offers VALUES ('o1', 'e1', 's1', 'Example Valve Co', 'EUR', 'EXW', null, now())`,
      `INSERT INTO ${SCHEMA}.supplier_offer_lines VALUES ('ol1', 'o1', 'el1', 1, 'HP-100 hose', 80, 10, null, 21, '80,00')`,
      `INSERT INTO ${SCHEMA}.callback_leads VALUES ('cb1', now(), 'Test Caller', 'caller@${TAG}.client.example', '+971500000000', null, null, 'closed')`,
      `INSERT INTO ${SCHEMA}.counters VALUES ('quote', 2026, 12)`,
    ])
      await su.$executeRawUnsafe(sql)

    // Mail: the backfill is done for both mailboxes; four threads in the mirror.
    for (const id of [world.salesId, world.purchaseId])
      await su.mailboxSyncState.upsert({
        where: { mailboxId: id },
        create: {
          mailboxId: id,
          backfillState: {
            months: 24,
            phase: 'done',
            listed: 4,
            queued: 4,
            skipped: 0,
            alreadyStored: 0,
            windows: [],
            index: 0,
            pageToken: null,
            etaMinutes: null,
            startedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        },
        update: {
          backfillState: {
            months: 24,
            phase: 'done',
            listed: 4,
            queued: 4,
            skipped: 0,
            alreadyStored: 0,
            windows: [],
            index: 0,
            pageToken: null,
            etaMinutes: null,
            startedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        },
      })
    const day = (d: number) => new Date(Date.now() - d * 86_400_000)
    const thread = async (
      box: string,
      subject: string,
      msgs: Array<{
        dir: 'inbound' | 'outbound'
        from: string
        to: string
        body: string
        at: Date
        files?: string[]
      }>
    ) => {
      const t = await opsDb.mailThread.create({
        data: {
          mailboxId: box,
          gmailThreadId: `t-${TAG}-${randomUUID()}`,
          subject,
          lastMessageAt: msgs.at(-1)!.at,
        },
        select: { id: true },
      })
      for (const m of msgs) {
        const row = await opsDb.mailMessage.create({
          data: {
            mailboxId: box,
            threadId: t.id,
            gmailMessageId: `g-${TAG}-${randomUUID()}`,
            direction: m.dir,
            fromAddress: m.from,
            toAddresses: [m.to],
            ccAddresses: [],
            subject,
            bodyText: m.body,
            bodyTextHash: randomUUID(),
            sentAt: m.at,
            labelsApplied: [],
            origin: 'backfill',
            hasAttachments: !!m.files?.length,
          },
          select: { id: true },
        })
        for (const f of m.files ?? [])
          await opsDb.mailAttachment.create({
            data: {
              messageId: row.id,
              gmailAttachmentId: randomUUID(),
              filename: f,
              mimeType: 'application/pdf',
              sizeBytes: 1000,
            },
          })
      }
      return t.id
    }
    const sales = (
      await opsDb.mailbox.findUniqueOrThrow({
        where: { id: world.salesId },
        select: { address: true },
      })
    ).address
    const purchase = (
      await opsDb.mailbox.findUniqueOrThrow({
        where: { id: world.purchaseId },
        select: { address: true },
      })
    ).address
    await thread(world.salesId, 'RFQ hoses', [
      {
        dir: 'inbound',
        from: `Buyer <buyer@${TAG}.client.example>`,
        to: sales,
        body: 'Please quote 10 pcs HP-100',
        at: day(40),
      },
      {
        dir: 'outbound',
        from: sales,
        to: `buyer@${TAG}.client.example`,
        body: `Our quotation ${N(500)} attached.`,
        at: day(39),
        files: [`${N(500).replace('/', '-')}.pdf`],
      },
      {
        dir: 'inbound',
        from: `buyer@${TAG}.client.example`,
        to: sales,
        body: 'Please find our purchase order attached.',
        at: day(30),
      },
    ])
    await thread(world.salesId, 'Enquiry for gauges', [
      {
        dir: 'inbound',
        from: `Person <someone.${TAG}@gmail.com>`,
        to: sales,
        body: 'Please quote 2 gauges',
        at: day(10),
      },
    ])
    await thread(world.salesId, 'Weekly offers', [
      {
        dir: 'inbound',
        from: `offers@${TAG}.news.example`,
        to: sales,
        body: 'Big sale',
        at: day(5),
      },
    ])
    await thread(world.purchaseId, 'Our offer', [
      {
        dir: 'inbound',
        from: `quotes@${TAG}.valve.example`,
        to: purchase,
        body: 'Best offer for HP-100',
        at: day(20),
      },
    ])

    // Zoho, faked at the client.
    const est = [
      {
        estimate_id: `${TAG}-e1`,
        estimate_number: N(450),
        date: day(15).toISOString().slice(0, 10),
        status: 'accepted',
        customer_id: 'zc1',
        currency_code: 'AED',
        total: 500,
        last_modified_time: day(15).toISOString(),
      },
      {
        estimate_id: `${TAG}-e2`,
        estimate_number: 'EST-0007',
        date: day(14).toISOString().slice(0, 10),
        status: 'sent',
        last_modified_time: day(14).toISOString(),
      },
    ]
    zoho.zohoSource.client = async () =>
      ({
        listModule: async (module: string) => ({
          items:
            module === 'contacts'
              ? [
                  {
                    contact_id: 'zc1',
                    contact_name: 'Sample Client LLC',
                    contact_type: 'customer',
                    email: `ap@${TAG}.client.example`,
                    last_modified_time: day(3).toISOString(),
                  },
                ]
              : module === 'estimates'
                ? est
                : [
                    {
                      invoice_id: `${TAG}-i1`,
                      invoice_number: 'INV-1',
                      reference_number: N(450),
                      total: 500,
                      last_modified_time: day(2).toISOString(),
                    },
                  ],
          hasMore: false,
          page: 1,
        }),
        getEstimate: async (id: string) => ({
          ...est.find((e) => e.estimate_id === id)!,
          line_items: [
            { name: 'HP-100', description: 'Hose assembly', quantity: 5, rate: 100, unit: 'EA' },
          ],
        }),
      }) as never

    const job = await svc.createImportJob({
      sources: ['gmail_sales', 'gmail_purchase', 'legacy_admin', 'zoho_books', 'uploaded_files'],
      monthsBack: 24,
      userId,
      exclusions: {
        senderRules: [{ kind: 'domain', value: `${TAG}.news.example` }],
        neverImport: [],
        neverImportDomains: [],
      },
    })
    jobId = job.id
    // A dropped tracker.
    const csv = new TextEncoder().encode(`Quote,Client\n${N(600)},Sample\n`)
    objects.set(`ops-imports/${jobId}/old-trackers/tracker.csv`, csv)
    await su.storedFile.create({
      data: {
        bucket: 'ops-imports',
        path: `${jobId}/old-trackers/tracker.csv`,
        filename: 'tracker.csv',
        mimeType: 'text/csv',
        sizeBytes: csv.byteLength,
        sha256: 'x'.repeat(64),
        source: 'upload',
      },
    })
    // A dropped directory list (2026-12-05): two companies, one by domain, one by name (personal mailbox).
    const dir = new TextEncoder().encode(
      'name,type,domain,contact_name,contact_email,refs\n' +
        `Example Valve Co,supplier,${TAG}.valve.example,A Buyer,a@${TAG}.valve.example,IH-RFQ-2612-P05\n` +
        `Example Valve Co,supplier,${TAG}.valve.example,B Buyer,b@${TAG}.valve.example,\n` +
        `Sample Traders,supplier,,,sample.${TAG}@gmail.com,\n`
    )
    objects.set(`ops-imports/${jobId}/directory/suppliers.csv`, dir)
    await su.storedFile.create({
      data: {
        bucket: 'ops-imports',
        path: `${jobId}/directory/suppliers.csv`,
        filename: 'suppliers.csv',
        mimeType: 'text/csv',
        sizeBytes: dir.byteLength,
        sha256: 'y'.repeat(64),
        source: 'upload',
      },
    })
    await svc.confirmImportWindow(jobId)
    await svc.startImportJob(jobId, userId)
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.externalNumberObservation.deleteMany({
        where: { value: { gte: 99_000_000n } },
      })
      await t.importCandidate.deleteMany({ where: { jobId } })
      await t.aiCall.deleteMany({ where: { importJobId: jobId } })
      await t.importStage.deleteMany({ where: { jobId } })
      await t.storedFile.deleteMany({ where: { path: { startsWith: `${jobId}/` } } })
      await t.importJob.deleteMany({ where: { id: jobId } })
      await t.$executeRawUnsafe(`DROP SCHEMA ${SCHEMA} CASCADE`)
    })
    await cleanQueue(opsDb, TAG)
    setStorageForTests(null)
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('reads every source into candidates and records the INDUS/Q evidence per source', async () => {
    const quiet = async () => ({ opsApp: 1, total: 5, busy: false })
    for (let i = 0; i < 60; i += 1) {
      const key = await stages.nextStage(jobId)
      if (!key) break
      const out = await stages.runStagePage(jobId, key, { pooler: quiet })
      expect(out.kind).toBe('page')
    }
    const fin = await sources.finaliseImport(jobId)
    await stages.markReadyToReview(jobId)

    const rows = await opsDb.importCandidate.groupBy({
      by: ['entity', 'sourceSystem'],
      where: { jobId },
      _count: { _all: true },
    })
    const count = (entity: string, source?: string) =>
      rows
        .filter((r) => r.entity === entity && (!source || r.sourceSystem === source))
        .reduce((n, r) => n + r._count._all, 0)
    // Companies: client domain + personal address (sales), supplier domain (purchase), account + supplier (old admin), Zoho contact.
    expect(count('company', 'gmail_sales')).toBe(2)
    expect(count('company', 'gmail_purchase')).toBe(1)
    expect(count('company', 'legacy_admin')).toBe(2)
    expect(count('company', 'zoho_books')).toBe(1)
    // Enquiries: the won thread and the personal request (the newsletter is skipped), the old admin's one.
    expect(count('enquiry', 'gmail_sales')).toBe(2)
    expect(count('enquiry', 'legacy_admin')).toBe(1)
    // Quotations: two old-admin quotes, one INDUS/Q Zoho estimate, the dropped tracker.
    expect(count('quotation', 'legacy_admin')).toBe(2)
    expect(count('quotation', 'zoho_books')).toBe(1)
    expect(count('quotation', 'uploaded_files')).toBe(1)
    // The directory list: companies, not an enquiry.
    expect(count('company', 'uploaded_files')).toBe(2)
    expect(count('enquiry', 'uploaded_files')).toBe(0)
    expect(count('supplier_quote_line')).toBe(1)
    expect(count('callback')).toBe(1)
    expect(count('order')).toBe(1)
    expect(fin.prices.prices).toBeGreaterThanOrEqual(3)

    const won = await opsDb.importCandidate.findFirstOrThrow({
      where: {
        jobId,
        entity: 'enquiry',
        sourceSystem: 'gmail_sales',
        payload: { path: ['status'], equals: 'won' },
      },
    })
    expect(won.payload).toMatchObject({ poSeen: true, indusQ: [N(500)] })
    const zq = await opsDb.importCandidate.findFirstOrThrow({
      where: { jobId, entity: 'quotation', sourceSystem: 'zoho_books' },
    })
    expect(zq.payload).toMatchObject({ number: N(450), status: 'won', invoiceNumber: 'INV-1' })

    expect(fin.numbering).toMatchObject({
      gmail_sent: { max: 99_000_500 },
      zoho: { max: 99_000_450 },
      legacy_admin: { max: 99_000_410 },
      history_import: { max: 99_000_600 },
    })
    const job = await opsDb.importJob.findUniqueOrThrow({ where: { id: jobId } })
    expect(job.status).toBe('reviewing')
    expect(job.counters).toMatchObject({
      skippedSenders: 1,
      legacyCountersNote: expect.stringContaining('not trustworthy'),
    })
  })

  it('a batch result finds its thread again (the custom id keeps the thread id)', async () => {
    const cand = await opsDb.importCandidate.findFirstOrThrow({
      where: {
        jobId,
        entity: 'company',
        sourceSystem: 'gmail_sales',
        sourceKey: { startsWith: 'domain:' },
      },
    })
    const threadId = (cand.payload as { threadIds: string[] }).threadIds[0]!
    const msg = await opsDb.mailMessage.findFirstOrThrow({
      where: { threadId, subject: { not: null } },
    })
    const quote = msg.subject!
    const id = batches.customId('finding_companies', threadId)
    expect(id.length).toBeLessThanOrEqual(64)
    expect(batches.threadIdOfCustomId(id)).toBe(threadId)
    const items: BatchResultItem[] = [
      {
        customId: id,
        type: 'succeeded',
        message: {
          id: 'm',
          type: 'message',
          role: 'assistant',
          model: P1.MODEL,
          content: [
            {
              type: 'text',
              citations: null,
              text: JSON.stringify({
                kind: 'client_enquiry',
                counterpart: { name: null, type: 'client', signatureQuote: null },
                evidence: [{ quote }],
              }),
            },
          ],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 100, output_tokens: 20 },
        } as unknown as BatchResultItem extends { message: infer M } ? M : never,
      },
      // A custom id in the old, cut form matches nothing and is skipped, not thrown on.
      {
        customId: `${jobId.replace(/-/g, '')}_finding_companies_01a2`,
        type: 'errored',
        error: 'x',
      },
    ]
    mail.mailBatches.transport = () => ({
      create: async () => {
        throw new Error('not used')
      },
      retrieve: async (bid) => ({
        id: bid,
        status: 'ended',
        counts: { processing: 0, succeeded: 1, errored: 1, canceled: 0, expired: 0 },
      }),
      results: async function* results() {
        yield* items
      },
    })
    try {
      const open = {
        batchId: `msgbatch_${TAG}`,
        stage: 'finding_companies' as const,
        reservationId: '',
        promptVersion: P1.PROMPT_VERSION,
        submittedAt: new Date().toISOString(),
        task: 'classify',
      }
      await batches.recordOpenBatch(jobId, open)
      const out = await batches.handleEndedBatch(jobId, open)
      expect(out.handled).toBe(1)
      const after = await opsDb.importCandidate.findUniqueOrThrow({ where: { id: cand.id } })
      expect(after.evidence).toEqual([quote])
      expect(await batches.openBatch(jobId, open.batchId)).toBeNull()
    } finally {
      mail.mailBatches.transport = () => null
    }
  })

  it('a domain read from both mailboxes is named by one request, and the name reaches both candidates', async () => {
    const domain = `both-${TAG}.example`
    const signature = `Kind regards, Both Mailboxes Trading LLC, ${TAG}`
    const payload = (box: string) => ({
      name: 'both',
      type: 'supplier',
      domains: [domain],
      contacts: [{ name: box, email: `${box}@${domain}` }],
      seen: { first: null, last: null },
      volume: { enquiries: 0, rfqs: 1, threads: 1 },
      threadIds: [],
      signatures: [signature],
    })
    const ids: string[] = []
    for (const source of ['gmail_sales', 'gmail_purchase'] as const) {
      const c = await opsDb.importCandidate.create({
        data: {
          jobId,
          entity: 'company',
          sourceSystem: source,
          sourceKey: `domain:${domain}`,
          payload: payload(source),
          confidence: 'likely',
          status: 'pending',
        },
      })
      ids.push(c.id)
    }
    const sent: string[] = []
    const id = batches.customId('finding_enquiries', `co-${domain}`)
    const items: BatchResultItem[] = [
      {
        customId: id,
        type: 'succeeded',
        message: {
          id: 'm',
          type: 'message',
          role: 'assistant',
          model: P2.MODEL,
          content: [
            {
              type: 'text',
              citations: null,
              text: JSON.stringify({
                name: 'Both Mailboxes Trading LLC',
                country: 'AE',
                type: 'supplier',
                quote: 'Both Mailboxes Trading LLC',
              }),
            },
          ],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 100, output_tokens: 20 },
        } as unknown as BatchResultItem extends { message: infer M } ? M : never,
      },
    ]
    const ended = {
      id: `msgbatch_both_${TAG}`,
      status: 'ended' as const,
      counts: { processing: 0, succeeded: 1, errored: 0, canceled: 0, expired: 0 },
    }
    mail.mailBatches.transport = () => ({
      create: async (requests) => {
        sent.push(...requests.map((r) => r.custom_id))
        return ended
      },
      retrieve: async () => ended,
      results: async function* results() {
        yield* items
      },
    })
    try {
      const job = await opsDb.importJob.findUniqueOrThrow({ where: { id: jobId } })
      const page = await mail.mailEnquiriesPage({
        job,
        stage: { key: 'finding_enquiries', done: 0, total: null },
        cursor: null,
      })
      expect(page.waitForBatch).toBe(ended.id)
      // The API refuses a batch with a repeated custom id: one request per domain.
      expect(new Set(sent).size).toBe(sent.length)
      expect(sent.filter((x) => x === id)).toHaveLength(1)
      const open = await batches.openBatch(jobId, ended.id)
      const out = await batches.handleEndedBatch(jobId, open!)
      expect(out.handled).toBeGreaterThanOrEqual(1)
      const after = await opsDb.importCandidate.findMany({ where: { id: { in: ids } } })
      expect(after.map((c) => (c.payload as { name: string }).name)).toEqual([
        'Both Mailboxes Trading LLC',
        'Both Mailboxes Trading LLC',
      ])
    } finally {
      mail.mailBatches.transport = () => null
    }
  })

  it('a disconnected Zoho pauses only its stage', async () => {
    zoho.zohoSource.client = async () => {
      throw new ZohoError('ZOHO_NOT_CONNECTED', 'no')
    }
    const r = await zoho.zohoMatchPage({
      job: { id: jobId } as never,
      stage: { key: 'matching_zoho', done: 0, total: null },
      cursor: null,
    })
    expect(r).toMatchObject({ blocked: 'zoho', finished: false })
  })

  it('never-import matches any participant before a full fetch', () => {
    const never = { addresses: ['family@home.example'], domains: [] }
    expect(
      exclusionReason(
        { from: 'buyer@client.example', cc: 'Family <family@home.example>' },
        [],
        null,
        { addresses: [], domains: [] },
        never
      )
    ).toBe('never_import')
    expect(
      exclusionReason(
        { from: 'buyer@client.example' },
        [],
        null,
        { addresses: [], domains: [] },
        never
      )
    ).toBeNull()
  })
})
