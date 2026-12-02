import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Settings › Intake on the local database (S19-T05):
 *   - a visitor template edit: version checked, unknown merge fields and typed phones refused, an accepted edit
 *     goes back to awaiting sign-off with an activity row
 *   - "Send a test submission": the row goes through the website's outbox, Ops consumes it, the page sees it
 *   - the delivery log: Resend events move a system email's status forward only; a bounce marks the contact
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

const { updateVisitorTemplate, sendTestSubmission, testStatus } = await import('./settings')
const { processIntakeEvent } = await import('./process')
const { recordDelivery } = await import('../mail/delivery')

const TAG = `s19s${Date.now()}`

describe.skipIf(!DB_URL)('intake settings · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  let owner = ''
  let original: { subjectTemplate: string; bodyTemplate: string; signoffStatus: string } | null =
    null

  beforeAll(async () => {
    owner = (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id
    original = await opsDb.emailTemplate.findUniqueOrThrow({
      where: { key: 'visitor_callback_confirmed' },
      select: { subjectTemplate: true, bodyTemplate: true, signoffStatus: true },
    })
  })

  afterAll(async () => {
    if (original)
      await su.$executeRawUnsafe(
        `UPDATE ops.email_template SET "subjectTemplate" = $1, "bodyTemplate" = $2, "signoffStatus" = $3::ops."SignoffStatus" WHERE key = 'visitor_callback_confirmed'`,
        original.subjectTemplate,
        original.bodyTemplate,
        original.signoffStatus
      )
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.outbound_email WHERE "idempotencyKey" LIKE '${TAG}%'`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "subjectId" IN (SELECT id FROM ops.contact WHERE email LIKE '%@${TAG}.example.test')`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.contact WHERE email LIKE '%@${TAG}.example.test'`)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE name = 'Sample Client LLC ${TAG}'`)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('edits a visitor template with its version and merge fields; the edit awaits sign-off', async () => {
    const t = await opsDb.emailTemplate.findUniqueOrThrow({
      where: { key: 'visitor_callback_confirmed' },
      select: { version: true },
    })
    const base = {
      key: 'visitor_callback_confirmed' as const,
      subject: 'We will call you back',
      expectedVersion: t.version,
    }
    await expect(
      updateVisitorTemplate(
        { ...base, body: 'Dear {visitor_name}, {fax}', expectedVersion: t.version },
        { id: owner }
      )
    ).rejects.toThrow('Unknown merge field: {fax}')
    await expect(
      updateVisitorTemplate({ ...base, body: 'Call +971 4 000 0000' }, { id: owner })
    ).rejects.toThrow('Use {company_phone}')
    await expect(
      updateVisitorTemplate({ ...base, body: 'x', expectedVersion: t.version + 5 }, { id: owner })
    ).rejects.toThrow('Someone changed this email')
    const r = await updateVisitorTemplate(
      { ...base, body: 'Dear {visitor_name},\n\n{due_sentence}\n\n{company_name}' },
      { id: owner }
    )
    expect(r.version).toBe(t.version + 1)
    const after = await opsDb.emailTemplate.findUniqueOrThrow({
      where: { key: 'visitor_callback_confirmed' },
      select: { bodyTemplate: true, signoffStatus: true, updatedById: true },
    })
    expect(after).toEqual({
      bodyTemplate: 'Dear {visitor_name},\n\n{due_sentence}\n\n{company_name}',
      signoffStatus: 'awaiting',
      updatedById: owner,
    })
  })

  it('a test submission goes through the website outbox and is seen when Ops consumes it', async () => {
    h.emitted.length = 0
    const t0 = Date.now()
    const sent = await sendTestSubmission()
    expect(h.emitted).toEqual([
      { name: 'ops/intake.received', id: `intake:${sent.id}`, data: { id: sent.id } },
    ])
    expect(await testStatus(sent.sentAt)).toEqual({ received: null })
    expect(await processIntakeEvent(sent.id)).toEqual({ status: 'test' })
    const seen = await testStatus(sent.sentAt)
    expect(seen.received).not.toBeNull()
    console.log(`test submission round trip: ${Date.now() - t0} ms (outbox → consumed → seen)`)
    await su.$executeRawUnsafe(`DELETE FROM public.ops_intake_event WHERE id = $1::uuid`, sent.id)
  })

  it('delivery events move a system email forward only; a bounce marks the contact', async () => {
    const company = await opsDb.company.create({
      data: { name: `Sample Client LLC ${TAG}`, isClient: true },
      select: { id: true },
    })
    const email = `buyer@${TAG}.example.test`
    const contact = await opsDb.contact.create({
      data: { companyId: company.id, email, name: 'Test Buyer' },
      select: { id: true },
    })
    const providerMessageId = `em_${randomUUID()}`
    const row = await opsDb.outboundEmail.create({
      data: {
        channel: 'system',
        kind: 'visitor_acknowledgement',
        toAddresses: [email],
        ccAddresses: [],
        bccAddresses: [],
        subject: 'We have your request',
        bodyHtml: '<p>x</p>',
        bodyText: 'x',
        status: 'sent',
        idempotencyKey: `${TAG}:ack`,
        providerMessageId,
        contactId: contact.id,
      },
      select: { id: true },
    })
    expect(
      await recordDelivery({ type: 'email.delivered', emailId: providerMessageId })
    ).toMatchObject({ deliveryStatus: 'delivered', contactMarked: false })
    expect(
      await recordDelivery({ type: 'email.delivery_delayed', emailId: providerMessageId })
    ).toMatchObject({ deliveryStatus: 'delivered' })
    expect(
      await recordDelivery({ type: 'email.bounced', emailId: providerMessageId })
    ).toMatchObject({ deliveryStatus: 'bounced', contactMarked: true })
    expect(await recordDelivery({ type: 'email.opened', emailId: providerMessageId })).toEqual({
      status: 'ignored',
      why: 'type email.opened',
    })
    expect(await recordDelivery({ type: 'email.delivered', emailId: 'em_unknown' })).toEqual({
      status: 'ignored',
      why: 'no such email',
    })
    const out = await opsDb.outboundEmail.findUniqueOrThrow({
      where: { id: row.id },
      select: { deliveryStatus: true },
    })
    expect(out.deliveryStatus).toBe('bounced')
    expect(
      (
        await opsDb.contact.findUniqueOrThrow({
          where: { id: contact.id },
          select: { bouncedAt: true },
        })
      ).bouncedAt
    ).not.toBeNull()
  })
})
