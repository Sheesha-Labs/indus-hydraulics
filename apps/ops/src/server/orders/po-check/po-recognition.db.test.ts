import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../../mail-send/testing/fixture'

/**
 * #24 and #25 on the local database (S22-T03), with the model's answer given in the test:
 *   - a PO in the quotation's thread is read, matched to the quotation and, once confirmed, opens one PO check,
 *     files the PO, links the email to the enquiry and requests #25; no new enquiry, no ENQ number
 *   - a "PO" that is not one is Unsure and writes nothing
 *   - #25 drafts the receipt only; approval refuses a draft that carries terms
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const events: Array<{ name: string; data?: unknown }> = []
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string; data?: unknown }) => void events.push(e),
  emitEvent: async (e: { name: string; data?: unknown }) => (events.push(e), true),
}))

const { runActionForTest } = await import('../../assistant/testing/run-action')
const decisions = await import('../../assistant/decisions')
const ack = (await import('../../assistant/actions/ack-po-receipt')).default

const PO_TEXT = (n: string) => `PURCHASE ORDER No. PO-T-${n}
Against your quotation INDUS/Q7${n}
Item 1  Ball valve 2 inch Class 300  Qty 8
Payment: 30 days from invoice`

const answer = (n: string, isPo = true) => ({
  isPurchaseOrder: isPo,
  poNumber: isPo ? { value: `PO-T-${n}`, quote: `PURCHASE ORDER No. PO-T-${n}` } : null,
  poDate: null,
  currency: null,
  quotationRefs: isPo ? [`INDUS/Q7${n}`] : [],
  lines: isPo
    ? [
        {
          position: 1,
          clientPartNo: null,
          description: 'Ball valve 2 inch Class 300',
          qty: 8,
          uom: null,
          rate: null,
          quote: 'Ball valve 2 inch Class 300  Qty 8',
        },
      ]
    : [],
  terms: {
    payment: isPo
      ? { value: '30 days from invoice', quote: 'Payment: 30 days from invoice' }
      : null,
    deliveryDate: null,
    incoterm: null,
    latePenalty: null,
    documents: null,
    inspection: null,
    warranty: null,
  },
  authoriser: null,
})

describe.skipIf(!DB_URL)('client PO recognition · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const n = Date.now().toString().slice(-6)
  const ids = { thread: '', po: '', notPo: '', quotation: '', enquiry: '' }
  let owner = { id: '', initials: 'O' }

  beforeAll(async () => {
    const o = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    owner = { id: o.id, initials: o.initials }
    const mailbox = await opsDb.mailbox.findFirstOrThrow({
      where: { role: 'client' },
      select: { id: true, address: true },
    })
    const e = await opsDb.enquiry.findFirstOrThrow({
      where: { clientId: { not: null }, stage: { in: ['quoted', 'negotiation'] } },
      select: { id: true, clientId: true },
    })
    ids.enquiry = e.id
    ids.quotation = (
      await opsDb.quotation.create({
        data: {
          enquiryId: e.id,
          clientId: e.clientId,
          number: `INDUS/Q7${n}`,
          currency: 'AED',
          vatTreatment: 'local_standard',
          status: 'sent',
          sentAt: new Date(),
        },
        select: { id: true },
      })
    ).id
    ids.thread = (
      await opsDb.mailThread.create({
        data: {
          mailboxId: mailbox.id,
          gmailThreadId: `t-po-${n}`,
          subject: `INDUS/Q7${n}`,
          enquiryId: e.id,
        },
        select: { id: true },
      })
    ).id
    const msg = (suffix: string, body: string, cls: string) =>
      opsDb.mailMessage.create({
        data: {
          mailboxId: mailbox.id,
          threadId: ids.thread,
          gmailMessageId: `g-po-${n}-${suffix}`,
          rfcMessageId: `po-${n}-${suffix}@client.example.test`,
          direction: 'inbound',
          fromAddress: `buyer-${n}@client.example.test`,
          fromName: 'Sample Buyer',
          toAddresses: [mailbox.address],
          ccAddresses: [],
          subject: `Re: INDUS/Q7${n}`,
          bodyText: body,
          bodyTextHash: `po-${n}-${suffix}`,
          sentAt: new Date(),
          labelsApplied: [],
          origin: 'live',
          classification: cls as never,
        },
        select: { id: true },
      })
    ids.po = (await msg('a', PO_TEXT(n), 'client_po')).id
    ids.notPo = (
      await msg('b', 'We will send a PO next month once the budget is approved.', 'client_po')
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.po_check WHERE "enquiryId" = $1::uuid AND "clientPoNumber" = $2`,
        ids.enquiry,
        `PO-T-${n}`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.document WHERE kind = 'client_po' AND number = $1`,
        `PO-T-${n}`
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.assistant_action WHERE "subjectId" = ANY($1::uuid[])`,
        [ids.po, ids.notPo]
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.mail_thread WHERE id = $1::uuid`, ids.thread)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid AND note LIKE $2`,
        ids.enquiry,
        '%PO-T-%'
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.quotation WHERE id = $1::uuid`, ids.quotation)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('reads a PO in the thread, matches it, and opens one PO check when confirmed', async () => {
    const enquiriesBefore = await opsDb.enquiry.count()
    const r = await runActionForTest(
      {
        actionKey: 'recognise_client_po',
        subjectType: 'mail_message',
        subjectId: ids.po,
        trigger: 'mail.classified',
        origin: 'live',
        sourceVersion: `mail:${ids.po}`,
      },
      answer(n)
    )
    expect(r.state).toBe('proposed')
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: r.actionId },
      select: { version: true, headline: true, confidence: true },
    })
    expect(a.headline).toContain(`matched PO-T-${n} to INDUS/Q7${n}`)
    expect(a.confidence).toBe('sure')
    const out = await decisions.approve(
      { actionId: r.actionId, version: a.version },
      { ...owner, role: 'owner', canSendSupplierMail: true, canSeeMargins: true }
    )
    expect(out).toMatchObject({ state: 'done' })
    const checks = await opsDb.poCheck.findMany({ where: { mailMessageId: ids.po } })
    expect(checks).toHaveLength(1)
    expect(checks[0]).toMatchObject({
      quotationId: ids.quotation,
      enquiryId: ids.enquiry,
      clientPoNumber: `PO-T-${n}`,
      status: 'open',
    })
    expect(
      await opsDb.mailLink.count({ where: { messageId: ids.po, subjectId: ids.enquiry } })
    ).toBe(1)
    expect(await opsDb.document.count({ where: { kind: 'client_po', number: `PO-T-${n}` } })).toBe(
      1
    )
    expect(await opsDb.enquiry.count()).toBe(enquiriesBefore)
    expect(
      events.some(
        (e) =>
          e.name === 'ops/action.requested' && JSON.stringify(e.data).includes('ack_po_receipt')
      )
    ).toBe(true)
  })

  it('leaves a mail that is not a PO alone', async () => {
    const r = await runActionForTest(
      {
        actionKey: 'recognise_client_po',
        subjectType: 'mail_message',
        subjectId: ids.notPo,
        trigger: 'mail.classified',
        origin: 'live',
        sourceVersion: `mail:${ids.notPo}`,
      },
      answer(n, false)
    )
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: r.actionId },
      select: { confidence: true },
    })
    expect(a.confidence).toBe('unsure')
    expect(await opsDb.poCheck.count({ where: { mailMessageId: ids.notPo } })).toBe(0)
  })

  it('#25 drafts the receipt only, and approval refuses terms', async () => {
    const check = await opsDb.poCheck.findFirstOrThrow({
      where: { mailMessageId: ids.po },
      select: { id: true },
    })
    const r = await runActionForTest({
      actionKey: 'ack_po_receipt',
      subjectType: 'mail_message',
      subjectId: ids.po,
      enquiryId: ids.enquiry,
      trigger: 'po.recognised',
      origin: 'live',
      sourceVersion: check.id,
    })
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: r.actionId },
      select: { output: true, state: true },
    })
    const out = a.output as { body: string; terms: unknown[] }
    expect(out.body).toContain(
      `we have received your purchase order PO-T-${n} and will confirm it within 1 working day`
    )
    expect(out.terms).toEqual([])
    const refused = await ack.approvalCheck!(
      { subject: 'Re: PO', body: 'Thank you. We will deliver within 6 weeks, DAP Jebel Ali.' },
      {
        actionKey: 'ack_po_receipt',
        subjectType: 'mail_message',
        subjectId: ids.po,
        enquiryId: ids.enquiry,
        trigger: 'person',
        origin: 'live',
        sourceVersion: check.id,
      }
    )
    expect(refused).toMatch(/The terms go on the order acknowledgement/)
  })
})
