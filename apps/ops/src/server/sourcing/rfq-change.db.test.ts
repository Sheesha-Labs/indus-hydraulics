import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import type { StructuredResult } from '@indus/ops-ai'
import type { IdentifierFindings } from '../assistant/prompts/identifier-check.v1'
import { localDatabaseUrl } from '../mail-send/testing/fixture'
import { releaseSeedMailboxes, seedSentRfq, type SentRfqSeed } from './testing/chasing-seed'

/**
 * S14-T03 on the local database: a quantity change and an added line in the same trade reach only the RFQ they
 * touch — the supplier who quoted the line (revise and add), the one asked (not yet quoted), and the one away
 * (dated to their return); the other RFQs are listed untouched; the lines as sent and the stale quote line follow;
 * each update replies in the supplier's own thread with a single "Re:"; approving schedules them with one undo and
 * the change is sent when they leave. Dropping every line of an RFQ asks for a withdrawal instead.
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

const TAG = `s14r${Date.now().toString(36)}`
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

describe.skipIf(!DB_URL)('RFQ changes after sending · local database', () => {
  let lines: typeof import('../enquiry/lines')
  let change: typeof import('./rfq-change')
  let decisions: typeof import('../assistant/decisions')
  let run: typeof import('../assistant/testing/run-action')
  let s: SentRfqSeed
  let owner: { id: string; initials: string }
  let quotedLine = ''
  let otherRfqRef = ''
  let quoteLineId = ''
  let lineNo = 0

  beforeAll(async () => {
    lines = await import('../enquiry/lines')
    change = await import('./rfq-change')
    decisions = await import('../assistant/decisions')
    run = await import('../assistant/testing/run-action')
    owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true, initials: true },
    })
    s = await seedSentRfq(opsDb, {
      tag: TAG,
      ref: `ENQ-2087-${String(Date.now()).slice(-6)}`,
      sentDays: 10,
      recipients: [
        { supplier: 3, replyByDays: 3, status: 'quoted' },
        { supplier: 4, replyByDays: 3 },
        { supplier: 5, replyByDays: 3, status: 'auto_reply', outOfOfficeUntilDays: 6 },
      ],
    })
    // Another trade's RFQ was sent too: the change must leave it alone.
    const other = s.groups.find((g) => g.rfqId !== s.rfqId)!
    otherRfqRef = (
      await opsDb.supplierRfq.update({
        where: { id: other.rfqId },
        data: { status: 'sent' },
        select: { ref: true },
      })
    ).ref
    const rl = await opsDb.supplierRfqLine.findFirstOrThrow({
      where: { rfqId: s.rfqId },
      orderBy: { position: 'asc' },
      select: { lineId: true },
    })
    quotedLine = rl.lineId
    lineNo = (
      await opsDb.enquiryLine.findUniqueOrThrow({ where: { id: quotedLine }, select: { no: true } })
    ).no
    const q = await opsDb.supplierQuote.create({
      data: {
        enquiryId: s.enquiryId,
        supplierId: s.seed.supplierIds[3]!,
        rfqId: s.rfqId,
        recipientId: s.recipientIds[0]!,
        receivedAt: new Date(),
        lines: { create: { enquiryLineId: quotedLine, unitPrice: 12.5, qtyOffered: 6 } },
      },
      select: { lines: { select: { id: true } } },
    })
    quoteLineId = q.lines[0]!.id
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

  let changeId = ''
  it('records the change on the RFQ it touches only, with who gets it and who waits', async () => {
    const group = await opsDb.supplierRfq.findUniqueOrThrow({
      where: { id: s.rfqId },
      select: { tradeGroupId: true },
    })
    const out = await lines.changeEnquiryLines({
      enquiryId: s.enquiryId,
      edits: [
        { kind: 'change_quantity', lineId: quotedLine, qty: '30' },
        {
          kind: 'add_lines',
          tradeGroupId: group.tradeGroupId!,
          description: 'Housing seal for limit switch',
          qty: '2',
          uom: 'pcs',
        },
      ],
      actor: { kind: 'user', id: owner.id },
    })
    expect(out.changes.map((c) => c.kind)).toEqual(['change_quantity', 'add_lines'])
    expect(events.at(-1)).toMatchObject({ name: 'ops/enquiry.lines.changed' })

    const rec = await change.recordRfqChanges({ enquiryId: s.enquiryId, changes: out.changes })
    expect(rec.untouched).toContain(otherRfqRef)
    expect(rec.withdraw).toEqual([])
    expect(rec.changes).toHaveLength(1)
    changeId = rec.changes[0]!.changeId
    const row = await opsDb.rfqChange.findUniqueOrThrow({ where: { id: changeId } })
    expect(row).toMatchObject({
      kind: 'change_quantity',
      status: 'draft',
      deferredRecipientIds: [s.recipientIds[2]],
    })
    expect((row.details as { affected: unknown }).affected).toEqual([
      { recipientId: s.recipientIds[0], reason: `Quoted line ${lineNo} · revise and add` },
      { recipientId: s.recipientIds[1], reason: `Asked line ${lineNo} · not yet quoted` },
    ])
    const rfqLines = await opsDb.supplierRfqLine.findMany({
      where: { rfqId: s.rfqId },
      orderBy: { position: 'asc' },
      select: { qtyAsked: true, addedAfterSendAt: true, lineId: true },
    })
    expect(rfqLines.find((l) => l.lineId === quotedLine)!.qtyAsked.toString()).toBe('30')
    expect(rfqLines.at(-1)!.addedAfterSendAt).not.toBeNull()
    expect(
      (await opsDb.supplierQuoteLine.findUniqueOrThrow({ where: { id: quoteLineId } })).staleReason
    ).toBe('quantity_changed_awaiting_revision')
  })

  it('drafts one update per supplier in its own thread; the away one waits for its return', async () => {
    const d = await change.draftRfqChange(changeId, { model: clearModel })
    expect(d).toHaveLength(3)
    expect(d.every((x) => x.passed)).toBe(true)
    const rows = await opsDb.outboundEmail.findMany({
      where: {
        kind: 'supplier_rfq_change',
        idempotencyKey: { startsWith: `rfqchange:${changeId}:` },
      },
      select: {
        subjectId: true,
        subject: true,
        threadId: true,
        inReplyToRfcId: true,
        scheduledFor: true,
        bodyText: true,
      },
    })
    for (const r of rows) {
      expect(r.subject.startsWith('Re: RFQ ')).toBe(true)
      expect(r.subject.startsWith('Re: Re:')).toBe(false)
      expect(r.threadId).toBe(s.threadIds[s.recipientIds.indexOf(r.subjectId!)])
      expect(r.inReplyToRfcId).not.toBeNull()
      expect(r.bodyText).toContain(
        'Further to our RFQ, please revise line 1 quantity to 30 pcs and please also quote:'
      )
      expect(r.bodyText).toContain('Housing seal for limit switch')
      expect(r.bodyText).toContain('All other lines are unchanged.')
    }
    expect(rows.find((r) => r.subjectId === s.recipientIds[2])!.scheduledFor).not.toBeNull()
    expect(rows.find((r) => r.subjectId === s.recipientIds[0])!.scheduledFor).toBeNull()
  })

  it('the card asks; approving schedules all three with one undo; sent settles the change', async () => {
    const r = await run.runActionForTest({
      actionKey: 'rfq_change_followup',
      subjectType: 'supplier_rfq',
      subjectId: s.rfqId,
      enquiryId: s.enquiryId,
      trigger: 'test',
      origin: 'live',
      sourceVersion: `change:${changeId}`,
      mailboxId: s.purchaseMailboxId,
    })
    expect(r.state).toBe('proposed')
    const a = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: r.actionId },
      select: { version: true, headline: true, preview: true },
    })
    expect(a.headline).toMatch(/^Send an RFQ update on IH-RFQ-.+ to 3 suppliers\.$/)
    const m = (a.preview as { messages: { untouched: string[]; effect: string[] } }).messages
    expect(m.untouched).toContain(otherRfqRef)
    expect(m.effect[0]).toBe(
      `Quotes already captured for line ${lineNo} are marked “quantity changed · awaiting revision” on Compare.`
    )
    expect((await opsDb.rfqChange.findUniqueOrThrow({ where: { id: changeId } })).status).toBe(
      'proposed'
    )
    const out = await decisions.approve(
      { actionId: r.actionId, version: a.version },
      {
        id: owner.id,
        initials: owner.initials,
        role: 'owner',
        canSendSupplierMail: true,
        canSeeMargins: true,
      }
    )
    expect(out.state).toBe('queued')
    const rows = await opsDb.outboundEmail.findMany({
      where: { actionId: r.actionId },
      select: { id: true, status: true },
    })
    expect(rows.map((x) => x.status)).toEqual(['scheduled', 'scheduled', 'scheduled'])
    for (const x of rows) {
      await opsDb.outboundEmail.update({
        where: { id: x.id },
        data: { status: 'sent', sentAt: new Date(), gmailMessageId: `g-${x.id}` },
      })
      await decisions.settleActionForOutbound(x.id)
    }
    expect((await opsDb.rfqChange.findUniqueOrThrow({ where: { id: changeId } })).status).toBe(
      'sent'
    )
  })

  it('dropping every line of an RFQ asks for a withdrawal instead of an update', async () => {
    const rl = await opsDb.supplierRfqLine.findMany({
      where: { rfqId: s.rfqId, droppedAt: null },
      select: { lineId: true },
    })
    const out = await lines.changeEnquiryLines({
      enquiryId: s.enquiryId,
      edits: rl.map((l) => ({ kind: 'drop_lines' as const, lineId: l.lineId })),
      actor: { kind: 'user', id: owner.id },
    })
    const rec = await change.recordRfqChanges({ enquiryId: s.enquiryId, changes: out.changes })
    expect(rec.withdraw).toEqual([s.rfqId])
    expect(rec.changes).toEqual([])
  })
})
