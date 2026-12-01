import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import type { StructuredResult } from '@indus/ops-ai'
import type { IdentifierFindings } from '../assistant/prompts/identifier-check.v1'
import { localDatabaseUrl } from '../mail-send/testing/fixture'
import { releaseSeedMailboxes, seedSentRfq } from './testing/chasing-seed'

/**
 * S14-T04 on the local database: every line of an RFQ dropped → a withdrawal card with "Send a polite note" and
 * "Close quietly"; the note withdraws every supplier (out of their statistics), cancels the chasers and a queued
 * chaser, marks the RFQ Withdrawn and schedules one checked note per supplier in their thread; quietly sends nothing
 * and files each RFQ message under Indus/Withdrawn; the send gate stops a follow-up to a withdrawn supplier but not
 * the note; a bounced RFQ marks its supplier Bounced; blocking a supplier closes its RFQs quietly; a portal request
 * gives the Owner one task.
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

const TAG = `s14w${Date.now().toString(36)}`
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

describe.skipIf(!DB_URL)('withdrawals and RFQ states · local database', () => {
  let lines: typeof import('../enquiry/lines')
  let change: typeof import('./rfq-change')
  let withdraw: typeof import('./withdraw')
  let chasers: typeof import('./chasers')
  let decisions: typeof import('../assistant/decisions')
  let run: typeof import('../assistant/testing/run-action')
  let owner: { id: string; initials: string }
  const decider = () => ({
    id: owner.id,
    initials: owner.initials,
    role: 'owner' as const,
    canSendSupplierMail: true,
    canSeeMargins: true,
  })

  beforeAll(async () => {
    lines = await import('../enquiry/lines')
    change = await import('./rfq-change')
    withdraw = await import('./withdraw')
    chasers = await import('./chasers')
    decisions = await import('../assistant/decisions')
    run = await import('../assistant/testing/run-action')
    owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true, initials: true },
    })
  })

  afterAll(async () => {
    await releaseSeedMailboxes(opsDb)
    // Nothing this file queued stays queued for other suites' sweeps.
    await opsDb.outboundEmail.updateMany({
      where: { idempotencyKey: { startsWith: 'withdraw:' }, status: { in: ['scheduled', 'held'] } },
      data: { status: 'cancelled' },
    })
    await opsDb.$disconnect()
  })

  /** A sent RFQ whose every line is dropped, its withdrawal drafted and its card asked. */
  async function droppedCard(tag: string) {
    const s = await seedSentRfq(opsDb, {
      tag,
      ref: `ENQ-2085-${String(Date.now()).slice(-6)}`,
      recipients: [
        { supplier: 3, replyByDays: 3 },
        { supplier: 4, replyByDays: -2, status: 'no_reply' },
      ],
    })
    const rl = await opsDb.supplierRfqLine.findMany({
      where: { rfqId: s.rfqId },
      select: { lineId: true },
    })
    const out = await lines.changeEnquiryLines({
      enquiryId: s.enquiryId,
      edits: rl.map((l) => ({ kind: 'drop_lines' as const, lineId: l.lineId })),
      actor: { kind: 'user', id: owner.id },
    })
    const rec = await change.recordRfqChanges({ enquiryId: s.enquiryId, changes: out.changes })
    expect(rec.withdraw).toEqual([s.rfqId])
    const prep = await withdraw.prepareWithdrawal({
      scope: { rfqId: s.rfqId },
      version: out.version,
      reasonSentence: 'Our client no longer needs these items.',
      deps: { model: clearModel },
    })
    expect(prep.drafts).toBe(2)
    const r = await run.runActionForTest({
      actionKey: 'withdraw_rfq',
      subjectType: 'supplier_rfq',
      subjectId: s.rfqId,
      enquiryId: s.enquiryId,
      trigger: 'test',
      origin: 'live',
      sourceVersion: `dropped:${out.version}`,
      mailboxId: s.purchaseMailboxId,
    })
    return { s, actionId: r.actionId, state: r.state, key: prep.key }
  }

  it('a polite note withdraws everyone, cancels chasers and schedules one note each', async () => {
    const { s, actionId, state, key } = await droppedCard(`${TAG}n`)
    expect(state).toBe('proposed')
    // A chaser already queued for the overdue supplier, and a planned one.
    const queued = await opsDb.outboundEmail.create({
      data: {
        kind: 'supplier_chaser',
        mailboxId: s.purchaseMailboxId,
        toAddresses: ['x@example.test'],
        ccAddresses: [],
        bccAddresses: [],
        subject: 'Re: RFQ',
        bodyHtml: '<p>x</p>',
        status: 'scheduled',
        undoUntil: new Date(Date.now() + 300_000),
        idempotencyKey: `${TAG}-queued`,
        subjectType: 'supplier_rfq_recipient',
        subjectId: s.recipientIds[1]!,
      },
      select: { id: true },
    })
    await opsDb.rfqChaser.create({
      data: {
        rfqId: s.rfqId,
        recipientId: s.recipientIds[1]!,
        n: 1,
        dueAt: new Date(),
        status: 'planned',
      },
    })
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: actionId },
      select: { version: true, options: true, headline: true, preview: true },
    })
    expect((a.options as Array<{ key: string }>).map((o) => o.key)).toEqual(['note', 'quiet'])
    expect(a.headline).toMatch(/^Withdraw IH-RFQ-/)
    const effect = (a.preview as { messages: { effect: string[] } }).messages.effect
    expect(effect).toContain('Chasers cancelled')
    expect(effect[0]).toBe('RFQ status → Withdrawn for 2 suppliers')

    events.length = 0
    await decisions.approve({ actionId, version: a.version, optionValue: 'note' }, decider())
    const recips = await opsDb.supplierRfqRecipient.findMany({
      where: { rfqId: s.rfqId },
      select: { status: true, excludedFromStats: true },
    })
    expect(recips.every((r) => r.status === 'withdrawn' && r.excludedFromStats)).toBe(true)
    const rfq = await opsDb.supplierRfq.findUniqueOrThrow({ where: { id: s.rfqId } })
    expect(rfq).toMatchObject({ status: 'withdrawn', withdrawMode: 'note' })
    expect((await opsDb.outboundEmail.findUniqueOrThrow({ where: { id: queued.id } })).status).toBe(
      'cancelled'
    )
    expect(
      (await opsDb.rfqChaser.findFirstOrThrow({ where: { recipientId: s.recipientIds[1]! } }))
        .status
    ).toBe('cancelled')
    const notes = await opsDb.outboundEmail.findMany({
      where: { kind: 'supplier_rfq_withdrawal', idempotencyKey: { startsWith: `${key}:` } },
      select: { status: true, approvedById: true, bodyText: true, subject: true },
    })
    expect(notes.map((n) => n.status)).toEqual(['scheduled', 'scheduled'])
    expect(notes[0]!.approvedById).toBe(owner.id)
    expect(notes[0]!.bodyText).toContain(
      'Our client no longer needs these items. Thank you for your time on IH-RFQ-'
    )
    expect(notes[0]!.subject.startsWith('Re: RFQ ')).toBe(true)
    expect(events.filter((e) => e.name === 'ops/mail.send.requested')).toHaveLength(2)
    expect(events.filter((e) => e.name === 'ops/mail.send.cancelled')).toHaveLength(1)

    // The gate: a follow-up to a withdrawn supplier stops; the note itself goes.
    expect(
      await chasers.recipientOpenCheck({ outboundId: queued.id, kind: 'supplier_chaser' })
    ).toBe('recipient_closed')
    const note = await opsDb.outboundEmail.findFirstOrThrow({
      where: { kind: 'supplier_rfq_withdrawal', idempotencyKey: { startsWith: `${key}:` } },
      select: { id: true },
    })
    expect(
      await chasers.recipientOpenCheck({ outboundId: note.id, kind: 'supplier_rfq_withdrawal' })
    ).toBeNull()
  })

  it('closing quietly sends nothing and files each RFQ message under Indus/Withdrawn', async () => {
    const { s, actionId } = await droppedCard(`${TAG}q`)
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: actionId },
      select: { version: true },
    })
    events.length = 0
    await decisions.approve({ actionId, version: a.version, optionValue: 'quiet' }, decider())
    expect(
      (await opsDb.supplierRfq.findUniqueOrThrow({ where: { id: s.rfqId } })).withdrawMode
    ).toBe('quiet')
    expect(
      await opsDb.outboundEmail.count({
        where: {
          kind: 'supplier_rfq_withdrawal',
          enquiryId: s.enquiryId,
          status: { not: 'draft' },
        },
      })
    ).toBe(0)
    expect(
      events
        .filter((e) => e.name === 'ops/rfq.withdrawn')
        .map((e) => (e.data as { outboundId: string }).outboundId)
        .sort()
    ).toEqual([...s.rfqOutboundIds].sort())
  })

  it('a bounced RFQ marks its supplier Bounced', async () => {
    const s = await seedSentRfq(opsDb, {
      tag: `${TAG}b`,
      ref: `ENQ-2085-${String(Date.now()).slice(-6)}`,
      recipients: [{ supplier: 3, replyByDays: 3 }],
    })
    const { handleBounce } = await import('../mail/bounce')
    const m = await opsDb.mailMessage.create({
      data: {
        mailboxId: s.purchaseMailboxId,
        threadId: s.threadIds[0]!,
        gmailMessageId: `${TAG}-bounce`,
        direction: 'inbound',
        origin: 'live',
        classification: 'bounce',
        fromAddress: 'mailer-daemon@example.test',
        toAddresses: ['purchase@example.test'],
        ccAddresses: [],
        subject: 'Undeliverable',
        sentAt: new Date(),
        labelsApplied: [],
        flags: {
          bounce: {
            hard: true,
            status: '5.2.2',
            diagnostic: 'mailbox full',
            xIndusOutbound: s.rfqOutboundIds[0]!,
          },
        },
      },
      select: { id: true },
    })
    const out = await handleBounce(m.id, null, {
      request: async () => 'x',
      emit: async () => undefined,
    })
    expect(out.kind).toBe('hard')
    const r = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: s.recipientIds[0]! },
    })
    expect(r.status).toBe('bounced')
    expect(r.bounceReason).toContain('mailbox full')
    // The shell's "failed to send" banner counts bounces of the last 24 hours on the shared purchase@; age this one
    // so other suites (shell-surfaces, team) do not see it.
    await opsDb.$executeRaw`UPDATE ops.outbound_email SET "updatedAt" = now() - interval '30 days' WHERE id = ${s.rfqOutboundIds[0]!}::uuid`
  })

  it('blocking a supplier closes its sent RFQs quietly, not counted', async () => {
    const s = await seedSentRfq(opsDb, {
      tag: `${TAG}k`,
      ref: `ENQ-2085-${String(Date.now()).slice(-6)}`,
      recipients: [{ supplier: 3, replyByDays: 3 }],
    })
    const { blockSupplier } = await import('../directory/block')
    const out = await opsDb.$transaction((tx) =>
      blockSupplier(
        tx,
        s.seed.supplierIds[3]!,
        { reason: 'counterfeit', evidence: [] },
        { id: owner.id }
      )
    )
    expect(out.labelEvents.map((e) => e.name)).toEqual(['ops/rfq.withdrawn'])
    const r = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: s.recipientIds[0]! },
    })
    expect(r).toMatchObject({ status: 'withdrawn', excludedFromStats: true })
  })

  it('a supplier asking for portal registration gives the Owner one task', async () => {
    const s = await seedSentRfq(opsDb, {
      tag: `${TAG}p`,
      ref: `ENQ-2085-${String(Date.now()).slice(-6)}`,
      recipients: [{ supplier: 3, replyByDays: 3 }],
    })
    const { noteRegistrationRequest } = await import('./rfq-states')
    const msg = await opsDb.mailMessage.create({
      data: {
        mailboxId: s.purchaseMailboxId,
        threadId: s.threadIds[0]!,
        gmailMessageId: `${TAG}-portal`,
        direction: 'inbound',
        origin: 'live',
        fromAddress: 'sales@example.test',
        toAddresses: ['purchase@example.test'],
        ccAddresses: [],
        subject: 'Re: RFQ',
        bodyText: 'Please register on our supplier portal to receive a quotation.',
        sentAt: new Date(),
        labelsApplied: [],
      },
      select: { id: true },
    })
    const id = await noteRegistrationRequest(msg.id)
    expect(id).not.toBeNull()
    expect(await noteRegistrationRequest(msg.id)).toBe(id)
    const t = await opsDb.task.findUniqueOrThrow({ where: { id: id! } })
    expect(t).toMatchObject({ kind: 'register_portal', assigneeId: owner.id })
    expect(t.title).toMatch(/^Register or decline: .+ asks for portal registration on IH-RFQ-/)
  })
})
