import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl, memoryStorage } from '../mail-send/testing/fixture'

/**
 * S17-T04 on the local database (ADR-07, ADR-11, ADR-15): with the quotation numbers unseeded, approving #20 is
 * refused with the explicit sentence and nothing changes; a Helper is refused by the approval AND by the
 * owner_only_approval trigger; seeded (a fictional local block), the Owner's approval allocates INDUS/Q in the
 * approving transaction, issues the PDF once with its SHA-256, attaches it and schedules one email from sales@ in
 * the client's thread; Undo inside the window releases the number and the next approval takes the same one; once
 * sent, the quotation and its document are Sent and the enquiry is Quoted.
 */
const DB_URL = localDatabaseUrl()
const emitted: { name: string; data: Record<string, unknown> }[] = []
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
  withScope: (fn: (s: { setTag: () => void }) => void) => fn({ setTag: () => undefined }),
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string; data: Record<string, unknown> }) => {
    emitted.push(e)
  },
  emitEvent: async (e: { name: string; data: Record<string, unknown> }) => {
    emitted.push(e)
    return true
  },
}))

const TAG = `s17s${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('Send quotation (#20) · local database', () => {
  let w: Awaited<ReturnType<typeof import('../quotes/testing/compare-seed').seedCompareWorld>>
  let quotationId: string
  type Who = {
    id: string
    initials: string
    role: 'owner' | 'helper'
    canSeeMargins: boolean
    canSendSupplierMail: boolean
  }
  let owner: Who
  let helper: Who
  let bankId = ''
  let decisions: typeof import('../assistant/decisions')
  let storage: typeof import('../storage/storage')
  let wasSeeded: Date | null = null
  let base = 0
  const objects = new Map<string, Uint8Array>()

  const seed = async (on: boolean) => {
    await opsDb.numberSequence.update({
      where: { key: 'quotation' },
      data: { seededAt: on ? new Date() : null },
    })
  }

  const request = () => ({
    actionKey: 'send_quotation',
    subjectType: 'quotation' as const,
    subjectId: quotationId,
    enquiryId: w.enquiryId,
    trigger: 'test',
    origin: 'live' as const,
    sourceVersion: `send:${TAG}:${Date.now()}`,
  })

  beforeAll(async () => {
    process.env.OPS_TOKEN_KEYS ??= JSON.stringify({ t1: Buffer.alloc(32, 4).toString('base64') })
    process.env.OPS_TOKEN_KEY_ACTIVE ??= 't1'
    // S18-T07: client links are signed (a fixed local test secret).
    process.env.OPS_DOC_TOKEN_SECRET ??= Buffer.alloc(48, 5).toString('base64')
    storage = await import('../storage/storage')
    storage.setStorageForTests(memoryStorage(objects))
    await import('../assistant/actions')
    decisions = await import('../assistant/decisions')
    w = await (
      await import('../quotes/testing/compare-seed')
    ).seedCompareWorld(opsDb, {
      tag: TAG,
      ref: `ENQ-2026-${String(Date.now() % 9000).padStart(4, '0')}`,
    })
    await (await import('../sourcing/testing/chasing-seed')).seedClientThread(opsDb, w.sent, TAG)
    const o = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true, initials: true },
    })
    owner = { ...o, role: 'owner', canSeeMargins: true, canSendSupplierMail: true }
    const h = await opsDb.user.findFirstOrThrow({
      where: { role: 'helper', status: 'active' },
      select: { id: true, initials: true },
    })
    helper = { ...h, role: 'helper', canSeeMargins: false, canSendSupplierMail: true }
    // The bank block the Owner confirmed (open item 1): a neutral fixture, archived afterwards.
    bankId = (
      await opsDb.ownBankAccount.create({
        data: {
          bankName: 'TEST BANK',
          accountName: 'Test account',
          currency: 'AED',
          iban: 'AE00 0000 0000 0000 0000 000',
          printLines: ['TEST BANK · Test account'],
          source: 'manual',
          signoffStatus: 'signed_off',
          confirmedById: o.id,
          confirmedAt: new Date(),
        },
        select: { id: true },
      })
    ).id
    await (
      await import('../quotes/selection')
    ).selectScenario({ ref: w.ref, scenario: 'lowest_landed' }, owner)
    const r = await (await import('../pricing/price-quotation')).priceQuotation(w.enquiryId, owner)
    quotationId = r.quotationId
    // No stamp image locally: make this one without (board 161's own recovery).
    await opsDb.quotation.update({ where: { id: quotationId }, data: { stampMode: 'no_stamp' } })
    // A fictional local block far above anything real (never in production; S21 seeds INDUS/Q there).
    const seq = await opsDb.numberSequence.findUniqueOrThrow({ where: { key: 'quotation' } })
    wasSeeded = seq.seededAt
    base = 900_000_000 + Math.floor(Math.random() * 1_000_000)
    await opsDb.numberCounter.upsert({
      where: { sequenceKey_scope: { sequenceKey: 'quotation', scope: '' } },
      create: { sequenceKey: 'quotation', scope: '', nextValue: base },
      update: { nextValue: base },
    })
  }, 120_000)

  afterAll(async () => {
    if (bankId)
      await opsDb.ownBankAccount.update({ where: { id: bankId }, data: { archivedAt: new Date() } })
    await opsDb.numberSequence.update({
      where: { key: 'quotation' },
      data: { seededAt: wasSeeded },
    })
    storage.setStorageForTests(null)
    await (await import('../sourcing/testing/chasing-seed')).releaseSeedMailboxes(opsDb)
  })

  const quotation = () =>
    opsDb.quotation.findUniqueOrThrow({
      where: { id: quotationId },
      select: { status: true, number: true, documentId: true, approvedById: true, sentAt: true },
    })

  let actionId = ''
  let version = 0

  it('unseeded: the card says so and approval is refused; nothing changes', async () => {
    await seed(false)
    const run = await (await import('../assistant/testing/run-action')).runActionForTest(request())
    expect(run.state).toBe('proposed')
    actionId = run.actionId
    const row = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: actionId },
      select: { version: true, headline: true, checks: true },
    })
    version = row.version
    expect(row.headline).toMatch(
      /^Send INDUS\/Q · next free to .+ for 4 lines, AED [\d,.]+ incl\. VAT$/
    )
    await expect(decisions.approve({ actionId, version }, owner)).rejects.toThrow(
      /Quotation numbers start at the cutover/
    )
    expect(await quotation()).toMatchObject({ status: 'draft', number: null })
    expect(await opsDb.outboundEmail.count({ where: { actionId } })).toBe(0)
  })

  it('a Helper is refused by the approval and by the database trigger', async () => {
    await seed(true)
    await expect(decisions.approve({ actionId, version }, helper)).rejects.toThrow(/Only the Owner/)
    await expect(
      opsDb.quotation.update({ where: { id: quotationId }, data: { approvedById: helper.id } })
    ).rejects.toThrow(/only the active owner can approve/)
  })

  let firstNumber = ''
  it('seeded: the number is allocated at approval, the PDF issued and attached, one email scheduled', async () => {
    emitted.length = 0
    const r = await decisions.approve({ actionId, version }, owner)
    expect(r.state).toBe('queued')
    expect(r.undoRemainingMs).toBeGreaterThan(0)
    const q = await quotation()
    expect(q.status).toBe('approved')
    expect(q.number).toBe(`INDUS/Q${base}`)
    firstNumber = q.number!
    expect(q.documentId).not.toBeNull()
    const doc = await opsDb.document.findUniqueOrThrow({
      where: { id: q.documentId! },
      select: { number: true, versions: { select: { sha256: true, sentOutboundId: true } } },
    })
    expect(doc.number).toBe(firstNumber)
    expect(doc.versions[0]!.sha256).toMatch(/^[0-9a-f]{64}$/)
    const out = await opsDb.outboundEmail.findMany({
      where: { actionId },
      select: {
        id: true,
        status: true,
        kind: true,
        subject: true,
        bodyText: true,
        threadId: true,
        inReplyToRfcId: true,
        mailbox: { select: { role: true } },
        attachments: { select: { filename: true } },
      },
    })
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({
      status: 'scheduled',
      kind: 'quotation',
      mailbox: { role: 'client' },
    })
    expect(out[0]!.subject).toMatch(/^Re: /)
    expect(out[0]!.threadId).not.toBeNull()
    expect(out[0]!.bodyText).toContain(firstNumber)
    expect(out[0]!.attachments.map((a) => a.filename)).toEqual([`INDUS-Q${base}.pdf`])
    expect(doc.versions[0]!.sentOutboundId).toBe(out[0]!.id)
    expect(emitted.some((e) => e.name === 'ops/mail.send.requested')).toBe(true)
    // A second click finds the card decided.
    await expect(decisions.approve({ actionId, version }, owner)).rejects.toThrow()
  })

  it('Undo inside the window releases the number; approving again takes the same one', async () => {
    const back = await decisions.undoApproval({ actionId }, owner)
    expect(await quotation()).toMatchObject({ status: 'draft', number: null, documentId: null })
    const issued = await opsDb.issuedNumber.findFirstOrThrow({
      where: { sequenceKey: 'quotation', formatted: firstNumber },
      select: { status: true },
    })
    expect(issued.status).toBe('released')
    const again = await opsDb.assistantAction.findUniqueOrThrow({
      where: { ref: back.ref },
      select: { id: true, version: true, state: true },
    })
    expect(again.state).toBe('proposed')
    actionId = again.id
    const r = await decisions.approve({ actionId, version: again.version }, owner)
    expect(r.state).toBe('queued')
    expect((await quotation()).number).toBe(firstNumber)
  })

  it('S18-T07: the online link is made at approval and is in the email; Undo withdraws it; the switch off makes none', async () => {
    const links = async (documentId: string, status: 'active' | 'withdrawn') =>
      opsDb.shareLink.findMany({
        where: { documentId, status },
        select: { id: true, withdrawnReason: true },
      })
    const outbound = () =>
      opsDb.outboundEmail.findFirstOrThrow({
        where: { actionId, status: { in: ['scheduled', 'held'] } },
        select: { bodyText: true },
      })
    const q1 = await quotation()
    expect(await links(q1.documentId!, 'active')).toHaveLength(1)
    const body = (await outbound()).bodyText ?? ''
    expect(body).toMatch(
      /You can also view and accept it online: https?:\/\/[^\s]+\/q\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/
    )
    expect(body).not.toContain('[online link')
    // The URL carries no name, number or email: only the signed link id.
    const token = /\/q\/([^\s]+)/.exec(body)![1]!
    expect(Buffer.from(token.split('.')[0]!, 'base64url').toString()).toMatch(
      /^\{"typ":"ops-doc","v":1,"lid":"[^"]+","exp":\d+\}$/
    )

    const back = await decisions.undoApproval({ actionId }, owner)
    const withdrawn = await links(q1.documentId!, 'withdrawn')
    expect(withdrawn.map((l) => l.withdrawnReason)).toContain('quotation undone')
    expect(await links(q1.documentId!, 'active')).toHaveLength(0)

    // The switch off: no link, and the email without the sentence.
    let again = await opsDb.assistantAction.findUniqueOrThrow({
      where: { ref: back.ref },
      select: { id: true, version: true },
    })
    actionId = again.id
    await decisions.approve({ actionId, version: again.version, toggle: false }, owner)
    const q2 = await quotation()
    expect(await links(q2.documentId!, 'active')).toHaveLength(0)
    expect((await outbound()).bodyText).not.toContain('view and accept it online')

    // Undo keeps the person's edits (S17): approved again, the switch stays off and still makes no link.
    const back2 = await decisions.undoApproval({ actionId }, owner)
    again = await opsDb.assistantAction.findUniqueOrThrow({
      where: { ref: back2.ref },
      select: { id: true, version: true },
    })
    actionId = again.id
    await decisions.approve({ actionId, version: again.version }, owner)
    expect(await links((await quotation()).documentId!, 'active')).toHaveLength(0)
  })

  it('board 106: the internal panel is the Owner’s only; the A4 and email carry no supplier name', async () => {
    const data = await import('../../data/send-quotation')
    const names = (
      await opsDb.company.findMany({ where: { id: { in: w.supplierIds } }, select: { name: true } })
    ).map((c) => c.name)
    expect(await data.getInternalEconomics(quotationId, helper)).toBeNull()
    const internal = await data.getInternalEconomics(quotationId, owner)
    expect(names.some((n) => internal!.sources.includes(n))).toBe(true)
    const v = (await data.getSendQuotation(w.ref, owner))!
    const client = JSON.stringify({ doc: v.doc.data, email: v.email })
    for (const n of names) expect(client).not.toContain(n)
    // a Helper sees the card read-only
    const hv = (await data.getSendQuotation(w.ref, helper))!
    expect(hv.card?.readOnly).toBe(true)
  })

  it('once sent: quotation and document Sent, the enquiry Quoted, the label asked for', async () => {
    const o = await opsDb.outboundEmail.findFirstOrThrow({
      where: { actionId, status: 'scheduled' },
      select: { id: true },
    })
    await opsDb.outboundEmail.update({
      where: { id: o.id },
      data: { status: 'sent', sentAt: new Date(), gmailMessageId: `g-${TAG}` },
    })
    emitted.length = 0
    await decisions.settleActionForOutbound(o.id)
    const q = await quotation()
    expect(q.status).toBe('sent')
    expect(q.sentAt).not.toBeNull()
    const doc = await opsDb.document.findUniqueOrThrow({
      where: { id: q.documentId! },
      select: { status: true },
    })
    expect(doc.status).toBe('sent')
    const e = await opsDb.enquiry.findUniqueOrThrow({
      where: { id: w.enquiryId },
      select: { stage: true },
    })
    expect(e.stage).toBe('quoted')
    expect(emitted.map((x) => x.name)).toContain('ops/quotation.sent')
  })
})
