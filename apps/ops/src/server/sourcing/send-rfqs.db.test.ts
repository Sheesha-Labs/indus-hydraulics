import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import type { StructuredResult } from '@indus/ops-ai'
import type { IdentifierFindings } from '../assistant/prompts/identifier-check.v1'
import { localDatabaseUrl, memoryStorage } from '../mail-send/testing/fixture'
import { seedGroups, seedSourcing, type SourcingSeed } from './testing/sourcing-seed'

/**
 * Sending one IH-RFQ ref (S12-T05) on the local database: the plan gives each supplier its own send time (UAE after
 * the hold; Japan and China in their morning, shown in their zone and in Dubai); approval schedules every draft at
 * once with one undo window and the recipients and the RFQ follow; a body edited after approval has no passing
 * check for its bytes, so the gate stops it; undo cancels the rows and puts fresh drafts back; a sent row marks its
 * recipient sent and the RFQ sent, a failed one returns its recipient to draft.
 */
const DB_URL = localDatabaseUrl()
const events: string[] = []
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string }) => void events.push(e.name),
  emitEvent: async (e: { name: string }) => {
    events.push(e.name)
    return true
  },
}))

const TAG = `s12x${Date.now().toString(36)}`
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

describe.skipIf(!DB_URL)('sending supplier RFQs · local database', () => {
  let draft: typeof import('./draft-rfq')
  let shortlist: typeof import('./shortlist')
  let sched: typeof import('./schedule-rfq-sends')
  let gate: typeof import('../identity/gate')
  let def: typeof import('../assistant/actions/send-supplier-rfqs').default
  let storage: typeof import('../storage/storage')
  let seed: SourcingSeed
  let rfqId = ''
  let ownerId = ''
  const objects = new Map<string, Uint8Array>()

  beforeAll(async () => {
    storage = await import('../storage/storage')
    storage.setStorageForTests(memoryStorage(objects))
    draft = await import('./draft-rfq')
    shortlist = await import('./shortlist')
    sched = await import('./schedule-rfq-sends')
    gate = await import('../identity/gate')
    def = (await import('../assistant/actions/send-supplier-rfqs')).default
    ownerId = (
      await opsDb.user.findFirstOrThrow({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
    ).id
    seed = await seedSourcing(opsDb, { tag: TAG, ref: `ENQ-2090-${String(Date.now()).slice(-6)}` })
    const groups = await seedGroups(opsDb, seed)
    rfqId = groups.find((g) => g.name === 'Bearings')!.rfqId
    for (const id of seed.supplierIds.slice(0, 3))
      await shortlist.addRecipient({ rfqId, supplierId: id, user: { id: ownerId } })
    await draft.prepareRfqDrafts(rfqId, { kind: 'user', id: ownerId }, new Date(), {
      model: clearModel,
    })
  })

  /** A real send_supplier_rfqs action row (the outbound rows reference it). */
  let seq = 0
  async function action(): Promise<string> {
    const a = await opsDb.assistantAction.create({
      data: {
        ref: `A-S12X-${Date.now()}-${seq++}`,
        actionKey: 'send_supplier_rfqs',
        levelAtTime: 'draft_and_ask',
        guardrails: [],
        subjectType: 'supplier_rfq',
        subjectId: rfqId,
        enquiryId: seed.enquiryId,
        headline: 'Send the RFQ',
        reasons: [],
        checks: [],
        confidence: 'sure',
        state: 'proposed',
        surface: 'review',
        inputs: {
          request: {
            actionKey: 'send_supplier_rfqs',
            subjectType: 'supplier_rfq',
            subjectId: rfqId,
            trigger: 'test',
            origin: 'live',
            sourceVersion: TAG,
          },
        },
      },
      select: { id: true },
    })
    return a.id
  }

  afterAll(async () => {
    storage.setStorageForTests(null)
    await opsDb.$disconnect()
  })

  it('plans each supplier in its own zone, all checks passed, the cap shown', async () => {
    // Monday 23 Nov 2026, 06:00 UTC = 10:00 Dubai, 15:00 Osaka, 14:00 Shanghai.
    const plan = await sched.sendPlan(rfqId, new Date('2026-11-23T06:00:00Z'))
    expect(plan.rows).toHaveLength(3)
    expect(plan.allPassed).toBe(true)
    expect(plan.firstContacts).toHaveLength(3)
    const label = (place: string) => plan.rows.find((r) => r.place === place)!.sendLabel
    expect(label('Dubai')).toMatch(/^Now · \d{2}:\d{2} Dubai$|Dubai$/)
    expect(label('Tokyo')).toMatch(/Tokyo = .*Dubai$/)
    expect(label('Shanghai')).toMatch(/Shanghai = .*Dubai$/)
    const v = await def.verify(plan, plan)
    expect(v.checks[0]).toMatchObject({ status: 'pass', label: 'Identifier check clear on all 3' })
    expect(v.confidence).toBe('likely')
    expect(def.toProposal(v, plan).headline).toBe(
      `Send ${plan.rfqRef} (bearings, 4 lines) to 3 suppliers.`
    )
  })

  it('approval schedules every draft with one undo window; an edit after approval is stopped at the gate', async () => {
    const actionId = await action()
    events.length = 0
    const now = new Date()
    const out = await sched.scheduleRfqSends({
      rfqId,
      actionId,
      basisHash: null,
      decidedById: ownerId,
      now,
    })
    expect(out.outboundIds).toHaveLength(3)
    expect(events.filter((e) => e === 'ops/mail.send.requested')).toHaveLength(3)
    const rows = await opsDb.outboundEmail.findMany({
      where: { id: { in: out.outboundIds } },
      select: { status: true, undoUntil: true, actionId: true, approvedById: true },
    })
    expect(
      rows.every(
        (r) => r.status === 'scheduled' && r.actionId === actionId && r.approvedById === ownerId
      )
    ).toBe(true)
    expect(new Set(rows.map((r) => r.undoUntil!.toISOString())).size).toBe(1)
    const recips = await opsDb.supplierRfqRecipient.findMany({
      where: { rfqId },
      select: { status: true, localSendLabel: true },
    })
    expect(recips.every((r) => r.status === 'scheduled' && r.localSendLabel)).toBe(true)
    expect(
      (
        await opsDb.supplierRfq.findUniqueOrThrow({
          where: { id: rfqId },
          select: { status: true },
        })
      ).status
    ).toBe('scheduled')

    // A body changed after the check: no run for those bytes, the gate stops it.
    await opsDb.outboundEmail.update({
      where: { id: out.outboundIds[0]! },
      data: { bodyText: 'Changed after approval.' },
    })
    expect(
      (
        await gate.identifierGate({
          outboundId: out.outboundIds[0]!,
          kind: 'supplier_rfq',
          basisHash: null,
        })
      ).passed
    ).toBe(false)
    expect(
      (
        await gate.identifierGate({
          outboundId: out.outboundIds[1]!,
          kind: 'supplier_rfq',
          basisHash: null,
        })
      ).passed
    ).toBe(true)

    // Undo within the window: cancelled, fresh drafts back, waiting for approval again.
    await sched.unscheduleRfqSends(actionId, now)
    const after = await opsDb.outboundEmail.findMany({
      where: { id: { in: out.outboundIds } },
      select: { status: true },
    })
    expect(after.every((r) => r.status === 'cancelled')).toBe(true)
    const drafts = await opsDb.outboundEmail.count({
      where: {
        subjectType: 'supplier_rfq_recipient',
        subjectId: {
          in: (
            await opsDb.supplierRfqRecipient.findMany({ where: { rfqId }, select: { id: true } })
          ).map((r) => r.id),
        },
        status: 'draft',
      },
    })
    expect(drafts).toBe(3)
    expect(
      (
        await opsDb.supplierRfq.findUniqueOrThrow({
          where: { id: rfqId },
          select: { status: true },
        })
      ).status
    ).toBe('awaiting_approval')
  })

  it('a sent row marks its recipient and the RFQ sent; a failed one returns its recipient to draft', async () => {
    const plan = await sched.sendPlan(rfqId)
    // The row changed under the gate test: redraft so every draft has a passing check again.
    await draft.prepareRfqDrafts(rfqId, { kind: 'user', id: ownerId }, new Date(), {
      model: clearModel,
    })
    const fresh = await sched.sendPlan(rfqId)
    const settledActionId = await action()
    const out = await sched.scheduleRfqSends({
      rfqId,
      actionId: settledActionId,
      basisHash: null,
      decidedById: ownerId,
      now: new Date(),
    })
    const [a, b] = fresh.rows
    await opsDb.$transaction(async (tx) => {
      await tx.outboundEmail.update({ where: { id: a!.outboundId! }, data: { status: 'sending' } })
      await tx.outboundEmail.update({
        where: { id: a!.outboundId! },
        data: { status: 'sent', sentAt: new Date(), gmailMessageId: `gm-${a!.outboundId}` },
      })
      const ev = await def.onOutboundSettled!(
        tx,
        {
          outboundId: a!.outboundId!,
          status: 'sent',
          subjectId: a!.recipientId,
          sentAt: new Date(),
        },
        { id: settledActionId, output: plan }
      )
      expect(ev).toEqual([
        {
          name: 'ops/rfq.sent',
          id: `rfq-sent:${a!.outboundId}`,
          data: { outboundId: a!.outboundId },
        },
      ])
      await def.onOutboundSettled!(
        tx,
        { outboundId: b!.outboundId!, status: 'failed', subjectId: b!.recipientId, sentAt: null },
        { id: settledActionId, output: plan }
      )
    })
    const r = await opsDb.supplierRfqRecipient.findMany({
      where: { id: { in: [a!.recipientId, b!.recipientId] } },
      select: { id: true, status: true },
    })
    expect(r.find((x) => x.id === a!.recipientId)!.status).toBe('sent')
    expect(r.find((x) => x.id === b!.recipientId)!.status).toBe('draft')
    expect(
      (
        await opsDb.supplierRfq.findUniqueOrThrow({
          where: { id: rfqId },
          select: { status: true },
        })
      ).status
    ).toBe('sent')
    expect(out.outboundIds).toHaveLength(3)
  })
})
