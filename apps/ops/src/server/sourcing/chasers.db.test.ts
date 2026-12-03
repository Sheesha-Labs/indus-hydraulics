import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import type { StructuredResult } from '@indus/ops-ai'
import type { IdentifierFindings } from '../assistant/prompts/identifier-check.v1'
import { localDatabaseUrl } from '../mail-send/testing/fixture'
import { releaseSeedMailboxes, seedSentRfq, type SentRfqSeed } from './testing/chasing-seed'

/**
 * S14-T01 on the local database: planning moves an overdue recipient to No reply and plans chaser 1 once; the
 * drafts reply in each supplier's thread from purchase@ with sales@ in Cc and a passing identifier run; the first
 * chaser of an RFQ asks (rule:chaser_first) and a repeat request returns the same card; approving schedules every
 * draft with one undo and a sent row counts the chaser; after that a chaser runs Do and tell (no person, the effect
 * schedules it); after three the escalation asks with its options, gives the Owner a task, and "Call them" stops
 * the chasers; a fourth chaser is refused.
 */
const DB_URL = localDatabaseUrl()
const events: Array<{ name: string; data?: unknown }> = []
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string; data?: unknown }) => void events.push(e),
  emitEvent: async (e: { name: string; data?: unknown }) => {
    events.push(e)
    return true
  },
}))

const TAG = `s14c${Date.now().toString(36)}`
const clearModel = async (): Promise<StructuredResult<IdentifierFindings>> => ({
  ok: true,
  value: { findings: [] },
  usage: {} as never,
  costUsd: '0',
  stopReason: 'end_turn',
  model: 'claude-sonnet-5-5',
  attempts: 1,
  callIds: [],
})

describe.skipIf(!DB_URL)('chasers · local database', () => {
  let chasers: typeof import('./chasers')
  let decisions: typeof import('../assistant/decisions')
  let run: typeof import('../assistant/testing/run-action')
  let s: SentRfqSeed
  let owner: { id: string; initials: string }
  const A = 0 // overdue, sent
  const B = 1 // not yet due
  const C = 2 // asked a question

  beforeAll(async () => {
    chasers = await import('./chasers')
    decisions = await import('../assistant/decisions')
    run = await import('../assistant/testing/run-action')
    const o = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true, initials: true },
    })
    owner = o
    s = await seedSentRfq(opsDb, {
      tag: TAG,
      ref: `ENQ-2095-${String(Date.now()).slice(-6)}`,
      recipients: [
        { supplier: 3, replyByDays: -6 },
        { supplier: 4, replyByDays: 4 },
        { supplier: 5, replyByDays: -6, status: 'replied_question' },
      ],
    })
    // The chase_suppliers rules as seeded (board 99 defaults).
    await opsDb.autopilotSetting.updateMany({
      where: { actionKey: 'chase_suppliers' },
      data: { level: 'do_and_tell' },
    })
  })

  afterAll(async () => {
    await releaseSeedMailboxes(opsDb)
    // Nothing this file queued stays queued for other suites' sweeps.
    await opsDb.outboundEmail.updateMany({
      where: { enquiryId: s.enquiryId, status: { in: ['scheduled', 'held'] } },
      data: { status: 'cancelled' },
    })
    await opsDb.assistantAction.updateMany({
      where: { enquiryId: s.enquiryId, state: { in: ['proposed', 'later'] } },
      data: { state: 'cancelled' },
    })
    await opsDb.$disconnect()
  })

  const decider = () => ({
    id: owner.id,
    initials: owner.initials,
    role: 'owner' as const,
    canSendSupplierMail: true,
    canSeeMargins: true,
  })

  const request = (n: number) => ({
    actionKey: 'chase_suppliers',
    subjectType: 'supplier_rfq' as const,
    subjectId: s.rfqId,
    enquiryId: s.enquiryId,
    trigger: 'test',
    origin: 'live' as const,
    sourceVersion: `n${n}`,
    mailboxId: s.purchaseMailboxId,
  })

  async function settle(outboundIds: string[]) {
    for (const id of outboundIds) {
      await opsDb.outboundEmail.update({
        where: { id },
        data: { status: 'sent', sentAt: new Date(), gmailMessageId: `g-${id}` },
      })
      await decisions.settleActionForOutbound(id)
    }
  }

  it('plans: overdue → No reply and chaser 1 once; not yet due waits; a question pauses', async () => {
    const first = await chasers.planChasers(new Date(), { rfqId: s.rfqId })
    expect(first.groups).toEqual([{ rfqId: s.rfqId, n: 1, recipientIds: [s.recipientIds[A]!] }])
    expect(first.movedToNoReply).toBe(1)
    const rows = await opsDb.supplierRfqRecipient.findMany({
      where: { id: { in: s.recipientIds } },
      select: { id: true, status: true, nextChaseAt: true },
    })
    const by = (i: number) => rows.find((r) => r.id === s.recipientIds[i])!
    expect(by(A).status).toBe('no_reply')
    expect(by(A).nextChaseAt).not.toBeNull()
    expect(by(B).status).toBe('sent')
    expect(by(B).nextChaseAt).not.toBeNull()
    expect(by(C).status).toBe('replied_question')
    expect(by(C).nextChaseAt).toBeNull()
    await chasers.planChasers(new Date(), { rfqId: s.rfqId })
    expect(await opsDb.rfqChaser.count({ where: { rfqId: s.rfqId } })).toBe(1)
  })

  it('drafts chaser 1 in the supplier’s own thread, checked', async () => {
    const d = await chasers.draftChasers(s.rfqId, 1, [s.recipientIds[A]!], { model: clearModel })
    expect(d).toHaveLength(1)
    expect(d[0]!.passed).toBe(true)
    const o = await opsDb.outboundEmail.findUniqueOrThrow({
      where: { id: d[0]!.outboundId! },
      select: {
        kind: true,
        status: true,
        subject: true,
        threadId: true,
        inReplyToRfcId: true,
        referencesRfcIds: true,
        ccAddresses: true,
        mailboxId: true,
        bodyText: true,
        identifierCheck: true,
      },
    })
    const sales = await opsDb.mailbox.findUniqueOrThrow({
      where: { id: s.salesMailboxId },
      select: { address: true },
    })
    expect(o).toMatchObject({
      kind: 'supplier_chaser',
      status: 'draft',
      threadId: s.threadIds[A]!,
      inReplyToRfcId: `<s14-${TAG}-0@indushydraulics.me>`,
      mailboxId: s.purchaseMailboxId,
    })
    expect(o.subject).toBe(
      `Re: RFQ ${s.rfqRef} — ${s.groups.find((g) => g.rfqId === s.rfqId)!.name} · 2 lines`
    )
    expect(o.ccAddresses).toContain(sales.address.toLowerCase())
    expect(o.bodyText).toContain(s.rfqRef)
    expect((o.identifierCheck as { passed: boolean }).passed).toBe(true)
    // Drafting again replaces the same draft (one per key and recipient).
    await chasers.draftChasers(s.rfqId, 1, [s.recipientIds[A]!], { model: clearModel })
    expect(
      await opsDb.outboundEmail.count({
        where: { kind: 'supplier_chaser', subjectId: s.recipientIds[A]! },
      })
    ).toBe(1)
  })

  it('an out-of-office moves reply-by past the return and proposes a stand-in on their own domain as Cc', async () => {
    const r = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: s.recipientIds[B]! },
      select: { contactId: true, replyBy: true, contact: { select: { email: true } } },
    })
    const domain = r.contact!.email!.split('@')[1]!
    const msg = await opsDb.mailMessage.create({
      data: {
        mailboxId: s.purchaseMailboxId,
        threadId: s.threadIds[B]!,
        gmailMessageId: `s14-${TAG}-ooo`,
        direction: 'inbound',
        origin: 'live',
        fromAddress: r.contact!.email!,
        toAddresses: ['purchase@example.test'],
        subject: 'Out of office',
        sentAt: new Date(),
        labelsApplied: [],
        flags: {
          ooo: { returnDate: null, alternate: { name: 'Stand In', email: `standin@${domain}` } },
        },
      },
      select: { id: true },
    })
    const until = new Date(r.replyBy!.getTime() + 3 * 86_400_000).toISOString().slice(0, 10)
    const out = await chasers.applyOutOfOffice({
      contactId: r.contactId!,
      until,
      messageId: msg.id,
    })
    expect(out.moved).toBe(1)
    const after = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: s.recipientIds[B]! },
      select: { status: true, replyBy: true, outOfOfficeUntil: true, proposedCcContactId: true },
    })
    expect(after.status).toBe('auto_reply')
    expect(after.outOfOfficeUntil?.toISOString().slice(0, 10)).toBe(until)
    expect(after.replyBy!.toISOString().slice(0, 10) > until).toBe(true)
    const cc = await opsDb.contact.findUniqueOrThrow({ where: { id: after.proposedCcContactId! } })
    expect(cc).toMatchObject({ email: `standin@${domain}`, sourceKind: 'email_signature' })
    const note = await opsDb.activityEvent.findFirst({
      where: { subjectId: s.recipientIds[B]!, note: { startsWith: 'Reply-by moved from' } },
      select: { note: true },
    })
    expect(note?.note).toMatch(/; chasers wait$/)
    // Away: nothing is planned for this recipient until after the return.
    const plan = await chasers.planChasers(new Date(), { rfqId: s.rfqId })
    expect(plan.groups.flatMap((g) => g.recipientIds)).not.toContain(s.recipientIds[B]!)
  })

  let firstActionId = ''
  it('the first chaser of an RFQ asks, once per (rfq, n)', async () => {
    const r1 = await run.runActionForTest(request(1))
    expect(r1.state).toBe('proposed')
    firstActionId = r1.actionId
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: r1.actionId },
      select: { headline: true, levelReasons: true, preview: true },
    })
    expect(a.headline).toBe(`Chase 1 supplier on ${s.rfqRef} · chaser 1.`)
    expect(JSON.stringify(a.levelReasons)).toContain('The first chaser of an RFQ waits for you')
    const again = await run.runActionForTest(request(1))
    expect(again.actionId).toBe(r1.actionId)
    expect(
      (await opsDb.rfqChaser.findFirstOrThrow({ where: { recipientId: s.recipientIds[A]!, n: 1 } }))
        .status
    ).toBe('proposed')
  })

  it('approving schedules the drafts with one undo; a sent row counts the chaser', async () => {
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: firstActionId },
      select: { version: true },
    })
    const r = await decisions.approve({ actionId: firstActionId, version: a.version }, decider())
    expect(r.state).toBe('queued')
    const rows = await opsDb.outboundEmail.findMany({
      where: { actionId: firstActionId },
      select: { id: true, status: true, approvedById: true, undoUntil: true },
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'scheduled', approvedById: owner.id })
    expect(events.some((e) => e.name === 'ops/mail.send.requested')).toBe(true)
    await settle(rows.map((x) => x.id))
    const rec = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: s.recipientIds[A]! },
      select: { chasersSent: true, lastChasedAt: true },
    })
    expect(rec.chasersSent).toBe(1)
    expect(rec.lastChasedAt).not.toBeNull()
    expect(
      (await opsDb.rfqChaser.findFirstOrThrow({ where: { recipientId: s.recipientIds[A]!, n: 1 } }))
        .status
    ).toBe('sent')
    expect(
      (await opsDb.assistantAction.findUniqueOrThrow({ where: { id: firstActionId } })).state
    ).toBe('done')
  })

  it('after the first approval, chaser 2 runs Do and tell: scheduled by the effect, no person', async () => {
    // Chaser 1 left five days ago: chaser 2 is due.
    await opsDb.supplierRfqRecipient.update({
      where: { id: s.recipientIds[A]! },
      data: { lastChasedAt: new Date(Date.now() - 5 * 86_400_000) },
    })
    const plan = await chasers.planChasers(new Date(), { rfqId: s.rfqId })
    expect(plan.groups).toEqual([{ rfqId: s.rfqId, n: 2, recipientIds: [s.recipientIds[A]!] }])
    await chasers.draftChasers(s.rfqId, 2, [s.recipientIds[A]!], { model: clearModel })
    const r = await run.runActionForTest(request(2))
    expect(r.state).toBe('running')
    const rows = await opsDb.outboundEmail.findMany({
      where: { actionId: r.actionId },
      select: { id: true, status: true, approvedById: true, bodyText: true },
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'scheduled', approvedById: null })
    expect(rows[0]!.bodyText).toContain('A short follow-up on our RFQ')
    await settle(rows.map((x) => x.id))
    expect(
      (await opsDb.supplierRfqRecipient.findUniqueOrThrow({ where: { id: s.recipientIds[A]! } }))
        .chasersSent
    ).toBe(2)
  })

  it('a fourth chaser is refused; after the last the escalation asks with its options', async () => {
    await opsDb.supplierRfqRecipient.update({
      where: { id: s.recipientIds[A]! },
      data: { chasersSent: 3, lastChasedAt: new Date(Date.now() - 86_400_000) },
    })
    // A chaser card for a supplier who already had three is blocked by resolveLevel (rule:chaser_max).
    await opsDb.rfqChaser.create({
      data: {
        rfqId: s.rfqId,
        recipientId: s.recipientIds[A]!,
        n: 3,
        dueAt: new Date(),
        status: 'planned',
      },
    })
    const blocked = await run.runActionForTest(request(3))
    expect(blocked).toMatchObject({ state: 'blocked', blocked: 'escalate' })
    // (ops_app may not delete chaser rows: the history stays.)
    await opsDb.rfqChaser.updateMany({
      where: { recipientId: s.recipientIds[A]!, n: 3 },
      data: { status: 'cancelled', skipReason: 'test' },
    })
    // A fourth is blocked before anything is drafted (and gather refuses n outside 1–3 besides).
    expect(await run.runActionForTest(request(4))).toMatchObject({
      state: 'blocked',
      blocked: 'escalate',
    })

    const plan = await chasers.planChasers(new Date(), { rfqId: s.rfqId })
    expect(plan.escalations).toEqual([s.recipientIds[A]!])
    const e = await run.runActionForTest({
      ...request(0),
      subjectType: 'supplier_rfq_recipient',
      subjectId: s.recipientIds[A]!,
      sourceVersion: 'escalate',
    })
    expect(e.state).toBe('proposed')
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: e.actionId },
      select: { options: true, headline: true, version: true },
    })
    expect((a.options as Array<{ key: string }>).map((o) => o.key)).toEqual(['call', 'drop'])
    expect(a.headline).toMatch(/chasers, no reply\. What next\?$/)
    const rec = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: s.recipientIds[A]! },
      select: { escalatedAt: true, escalationTaskId: true },
    })
    expect(rec.escalatedAt).not.toBeNull()
    const task = await opsDb.task.findUniqueOrThrow({ where: { id: rec.escalationTaskId! } })
    expect(task).toMatchObject({ status: 'open', assigneeId: owner.id })

    // Escalated: nothing more is planned for this recipient.
    const after = await chasers.planChasers(new Date(), { rfqId: s.rfqId })
    expect(after.escalations).toEqual([])

    // A card with options is never batch-approved.
    const batch = await decisions.batchApprove(
      [{ actionId: e.actionId, version: a.version }],
      decider()
    )
    expect(batch[0]).toMatchObject({ ok: false })

    await decisions.approve(
      { actionId: e.actionId, version: a.version, optionValue: 'call' },
      decider()
    )
    const tasks = await opsDb.task.findMany({
      where: { subjectId: s.recipientIds[A]! },
      select: { kind: true, status: true, title: true, sourceKey: true },
    })
    // S30-T05: the phone chase is a generated task (kind chase, one per recipient).
    const call = tasks.find((t) => t.kind === 'chase')
    expect(call?.title).toMatch(/^Call /)
    expect(call?.sourceKey).toBe(`chase:${s.recipientIds[A]!}:call`)
    expect(tasks.find((t) => t.kind === 'follow_up')?.status).toBe('done')
  })
})
