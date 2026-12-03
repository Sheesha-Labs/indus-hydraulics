import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import {
  buildQueueWorld,
  cleanQueue,
  localDatabaseUrl,
  type QueueWorld,
} from '../mail-send/testing/fixture'

/**
 * S19-T07 on the local database: the website's alert email and X-Indus-Intake.
 *   1. header present, the row already consumed → linked to its enquiry, no new enquiry, #1 not requested
 *   2. header present, the row not consumed yet → processed first, then linked (one enquiry)
 *   3. header with an id the outbox does not have → normal classification (and a Sentry warning)
 *   4. the same header from another sender (spoofed) → ignored, normal classification
 *   5. the alert in both mailboxes, purchase@ first → both linked; the batch's thread is the sales@ copy
 *   6. the alert stored while the pipeline was off → the backlog links it and does not classify it
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const h = vi.hoisted(() => ({
  emitted: [] as Array<{ name: string; data: Record<string, unknown> }>,
  sentry: [] as string[],
}))
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: (m: string) => void h.sentry.push(m),
  withScope: () => undefined,
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit-batch', () => ({
  emitEvents: async (es: Array<{ name: string; data: Record<string, unknown> }>) => {
    h.emitted.push(...es)
    return es.length
  },
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string; data: Record<string, unknown> }) =>
    void h.emitted.push(e),
  emitEvent: async (e: { name: string; data: Record<string, unknown> }) => (
    h.emitted.push(e),
    true
  ),
}))

const { processIntakeEvent } = await import('./process')
const { routeReceived } = await import('../mail/router')
const { requestBacklogBatch } = await import('../assistant/pipeline-switch')

const TAG = `s19a${Date.now()}`
const ALERT_FROM = 'sales@indushydraulics.com'

describe.skipIf(!DB_URL)('website alert email · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  let world: QueueWorld
  let pipeline: unknown

  async function outbox(email: string): Promise<string> {
    const rows = await su.$queryRawUnsafe<Array<{ id: string }>>(
      `INSERT INTO public.ops_intake_event ("kind", "sourceTable", "sourceId", "payload")
       VALUES ('website_rfq', 'rfqs', $1, $2::jsonb) RETURNING "id"::text`,
      `${TAG}-${randomUUID()}`,
      JSON.stringify({
        v: 1,
        kind: 'website_rfq',
        form: 'contact',
        contact: { name: 'Test Buyer', email, company: 'Sample Client LLC' },
        lines: [],
        message: 'Please quote 10 x 1/2in hose assemblies.',
        page: {},
        campaign: {},
        attachments: [],
        legacy: { table: 'rfqs', id: randomUUID() },
      })
    )
    return rows[0]!.id
  }

  async function alertMail(
    label: string,
    header: string | null,
    from = ALERT_FROM,
    mailbox: 'sales' | 'purchase' = 'sales'
  ): Promise<string> {
    const mailboxId = mailbox === 'sales' ? world.salesId : world.purchaseId
    const thread = await opsDb.mailThread.create({
      data: { mailboxId, gmailThreadId: `t-${TAG}-${label}` },
      select: { id: true },
    })
    const m = await opsDb.mailMessage.create({
      data: {
        mailboxId,
        threadId: thread.id,
        gmailMessageId: `g-${TAG}-${label}`,
        rfcMessageId: `${randomUUID()}@example.test`,
        direction: 'inbound',
        fromAddress: from,
        toAddresses: ['sales@example.test'],
        ccAddresses: [],
        subject: 'New enquiry · Contact form',
        bodyText: 'A website enquiry',
        bodyTextHash: randomUUID(),
        sentAt: new Date(),
        labelsApplied: [],
        origin: 'live',
        ...(header ? { headerFlags: { xIndusIntake: header } } : {}),
      },
      select: { id: true },
    })
    return m.id
  }

  const classifyAsked = (messageId: string) =>
    h.emitted.some(
      (e) =>
        e.name === 'ops/action.requested' &&
        e.data.actionKey === 'classify_mail' &&
        e.data.subjectId === messageId
    )

  beforeAll(async () => {
    world = await buildQueueWorld(opsDb, TAG)
    const row = await opsDb.settingsEntry.findUnique({
      where: { key: 'assistant.mail_pipeline_enabled' },
      select: { value: true },
    })
    pipeline = row?.value ?? null
    await su.$executeRawUnsafe(
      `UPDATE ops.settings_entry SET value = jsonb_set(value, '{enabled}', 'true') WHERE key = 'assistant.mail_pipeline_enabled'`
    )
  })

  afterAll(async () => {
    if (pipeline !== null)
      await su.$executeRawUnsafe(
        `UPDATE ops.settings_entry SET value = $1::jsonb WHERE key = 'assistant.mail_pipeline_enabled'`,
        JSON.stringify(pipeline)
      )
    const emails = `%@${TAG}.example.test`
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      const enquiries = `SELECT e.id FROM ops.enquiry e JOIN ops.contact c ON c.id = e."contactId" WHERE c.email LIKE '${emails}'`
      await t.$executeRawUnsafe(`DELETE FROM ops.mail_link WHERE "enquiryId" IN (${enquiries})`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" IN (${enquiries})`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.intake_batch WHERE "enquiryId" IN (${enquiries})`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.website_submission WHERE "payload"->'contact'->>'email' LIKE '${emails}'`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id IN (${enquiries})`)
      await t.$executeRawUnsafe(
        `CREATE TEMP TABLE s19a_co ON COMMIT DROP AS SELECT "companyId" FROM ops.contact WHERE email LIKE '${emails}'`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.contact WHERE email LIKE '${emails}'`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.company WHERE id IN (SELECT "companyId" FROM s19a_co)`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM public.ops_intake_event WHERE "sourceId" LIKE '${TAG}-%'`
      )
    })
    await cleanQueue(opsDb, TAG)
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('1 · the row already consumed: linked to its enquiry, no new enquiry, no classification', async () => {
    const email = `one@${TAG}.example.test`
    const id = await outbox(email)
    const done = await processIntakeEvent(id)
    expect(done.status).toBe('recorded')
    const mail = await alertMail('one', id)
    h.emitted.length = 0
    expect(await routeReceived({ messageId: mail })).toEqual({
      requested: null,
      skipped: 'website_alert',
    })
    expect(classifyAsked(mail)).toBe(false)
    const m = await opsDb.mailMessage.findUniqueOrThrow({
      where: { id: mail },
      select: {
        classification: true,
        confidence: true,
        handledState: true,
        links: { select: { subjectType: true, linkedBy: true, enquiryId: true } },
      },
    })
    const enquiryId = done.status === 'recorded' ? done.followUp.enquiryId : null
    expect(m).toEqual({
      classification: 'client_enquiry',
      confidence: 'sure',
      handledState: 'handled',
      links: [{ subjectType: 'enquiry', linkedBy: 'rule', enquiryId }],
    })
    expect(await opsDb.enquiry.count({ where: { contact: { email } } })).toBe(1)
    const batch = await opsDb.intakeBatch.findFirstOrThrow({
      where: { enquiryId: enquiryId! },
      select: { mailMessageId: true },
    })
    expect(batch.mailMessageId).toBe(mail)
    expect(h.emitted.some((e) => e.name === 'ops/mail.linked')).toBe(true)
  })

  it('2 · the row not consumed yet: processed first, then linked (one enquiry)', async () => {
    const email = `two@${TAG}.example.test`
    const id = await outbox(email)
    const mail = await alertMail('two', id)
    expect(await routeReceived({ messageId: mail })).toEqual({
      requested: null,
      skipped: 'website_alert',
    })
    expect(await opsDb.websiteSubmission.count({ where: { deliveryId: id } })).toBe(1)
    expect(await opsDb.enquiry.count({ where: { contact: { email } } })).toBe(1)
    expect(await processIntakeEvent(id)).toMatchObject({ status: 'already' })
  })

  it('3 · an id the outbox does not have: normal classification and a warning', async () => {
    const mail = await alertMail('three', randomUUID())
    h.emitted.length = 0
    h.sentry.length = 0
    const r = await routeReceived({ messageId: mail })
    expect(r.requested).toBeTruthy()
    expect(classifyAsked(mail)).toBe(true)
    expect(h.sentry).toEqual(['website alert email names an intake event that does not exist'])
  })

  it('4 · the same header from another sender is ignored', async () => {
    const email = `four@${TAG}.example.test`
    const id = await outbox(email)
    const mail = await alertMail('four', id, `attacker@${TAG}.example.test`)
    h.emitted.length = 0
    const r = await routeReceived({ messageId: mail })
    expect(r.requested).toBeTruthy()
    expect(classifyAsked(mail)).toBe(true)
    // Nothing was processed or linked on the spoofed mail's word.
    expect(await opsDb.websiteSubmission.count({ where: { deliveryId: id } })).toBe(0)
    expect(await opsDb.mailLink.count({ where: { messageId: mail } })).toBe(0)
  })

  it('5 · the alert in both mailboxes, purchase@ first: both linked, the batch takes the sales@ copy', async () => {
    const email = `five@${TAG}.example.test`
    const id = await outbox(email)
    const purchaseCopy = await alertMail('five-p', id, ALERT_FROM, 'purchase')
    const salesCopy = await alertMail('five-s', id)
    expect(await routeReceived({ messageId: purchaseCopy })).toMatchObject({
      skipped: 'website_alert',
    })
    const sub = await opsDb.websiteSubmission.findUniqueOrThrow({
      where: { deliveryId: id },
      select: { enquiryId: true },
    })
    const source = () =>
      opsDb.intakeBatch.findFirstOrThrow({
        where: { enquiryId: sub.enquiryId!, source: 'website' },
        select: { mailMessageId: true },
      })
    // The purchase@ copy is linked but never the visitor's thread.
    expect((await source()).mailMessageId).toBeNull()
    expect(await routeReceived({ messageId: salesCopy })).toMatchObject({
      skipped: 'website_alert',
    })
    expect((await source()).mailMessageId).toBe(salesCopy)
    for (const mail of [purchaseCopy, salesCopy])
      expect(
        await opsDb.mailLink.count({
          where: { messageId: mail, subjectType: 'enquiry', enquiryId: sub.enquiryId },
        })
      ).toBe(1)
    expect(await opsDb.enquiry.count({ where: { contact: { email } } })).toBe(1)
  })

  it('6 · stored while the pipeline was off: the backlog links it and does not classify it', async () => {
    const email = `six@${TAG}.example.test`
    const id = await outbox(email)
    expect(await processIntakeEvent(id)).toMatchObject({ status: 'recorded' })
    // Not routed: the pipeline was off when it arrived, so it waits unclassified for the backlog.
    const mail = await alertMail('six', id)
    const plain = await alertMail('six-plain', null, `buyer@${TAG}.example.test`)
    h.emitted.length = 0
    let cursor: Awaited<ReturnType<typeof requestBacklogBatch>>['next'] = null
    let linked = 0
    for (let n = 0; n < 20; n += 1) {
      const out = await requestBacklogBatch(cursor, { mailboxId: world.salesId })
      linked += out.linked
      if (!out.next) break
      cursor = out.next
    }
    expect(linked).toBeGreaterThanOrEqual(1)
    expect(classifyAsked(mail)).toBe(false)
    expect(classifyAsked(plain)).toBe(true)
    const m = await opsDb.mailMessage.findUniqueOrThrow({
      where: { id: mail },
      select: { classification: true, handledState: true },
    })
    expect(m).toEqual({ classification: 'client_enquiry', handledState: 'handled' })
    expect(await opsDb.enquiry.count({ where: { contact: { email } } })).toBe(1)
  })
})
