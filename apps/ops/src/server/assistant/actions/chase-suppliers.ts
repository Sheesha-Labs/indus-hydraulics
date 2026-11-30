import 'server-only'
import { localTimeLabel, longDate, tzForCountry, type RfqMessagesPreview } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../../lib/safe-message'
import {
  chaserKey,
  chaserPreview,
  chaserRules,
  closeChaseTask,
  createChaseTask,
  setChaserStatus,
} from '../../sourcing/chasers'
import {
  currentDraftIds,
  scheduleFollowUps,
  scheduleFollowUpsTx,
  undoMinutesTx,
  unscheduleFollowUps,
} from '../../sourcing/followups'
import { transitionRecipient } from '../../sourcing/recipient-transition'
import { registerAction } from '../registry'
import { actionRequestEvent } from '../request'
import type {
  ActionDefinition,
  ActionRequest,
  Check,
  EffectEvent,
  ProposalDraft,
  ProposalOption,
} from '../types'
import { writeTracked } from '../write-tracked'

/**
 * Action #13 `chase_suppliers` (S14-T01, ADR-10, boards 99 and 138). Two proposals under one catalogue row:
 *
 *   chase     subject supplier_rfq, sourceVersion "n<k>": chaser k to every supplier of that RFQ who is due it,
 *             one email each in their own thread from purchase@ (drafted and identifier-checked before the card).
 *             The first chaser of an RFQ always waits for a person (resolveLevel rule:chaser_first); after that it
 *             runs at its level (Do and tell: the effect schedules the drafts with the 5-minute undo). Batchable.
 *   escalate  subject supplier_rfq_recipient, sourceVersion "escalate": after the last chaser with no reply. The
 *             Owner gets a task now; the card offers Call them (Suggested) · Try another contact (a verified
 *             address on their own site, when there is one) · Drop from this RFQ and ask another supplier.
 *             Choosing any option stops the chasers. Decided one at a time (it has options).
 *
 * Never more than three chasers (a DB CHECK, the rules, and resolveLevel's block); never a client; same thread only;
 * nothing resent automatically.
 */
type ChaseIn = {
  variant: 'chase'
  rfqId: string
  n: number
  key: string
  preview: RfqMessagesPreview
}
type EscalateIn = {
  variant: 'escalate'
  recipientId: string
  rfqId: string
  enquiryId: string
  rfqRef: string
  preview: RfqMessagesPreview
  reasons: string[]
  ownerId: string | null
}
export type ChaseInput = ChaseIn | EscalateIn
export type ChaseOut = ChaseInput

const nOf = (request: ActionRequest) => Number(String(request.sourceVersion).replace(/^n/, ''))

async function draftsVersion(key: string): Promise<string> {
  const rows = await opsDb.outboundEmail.findMany({
    where: { kind: 'supplier_chaser', status: 'draft', idempotencyKey: { startsWith: `${key}:` } },
    select: { id: true, updatedAt: true },
  })
  return rows
    .map((r) => `${r.id}@${r.updatedAt.getTime()}`)
    .sort()
    .join(',')
}

async function gatherEscalation(recipientId: string): Promise<EscalateIn> {
  const r = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
    where: { id: recipientId },
    select: {
      id: true,
      supplierId: true,
      contactId: true,
      sentAt: true,
      replyBy: true,
      chasersSent: true,
      supplierTimezone: true,
      escalatedAt: true,
      supplier: { select: { id: true, name: true, phone: true, country: true } },
      contact: { select: { email: true, phone: true } },
      chasers: {
        where: { status: 'sent' },
        orderBy: { n: 'asc' },
        select: { n: true, dueAt: true, actionId: true },
      },
      rfq: {
        select: {
          id: true,
          ref: true,
          enquiryId: true,
          enquiry: { select: { ref: true } },
          tradeGroup: { select: { name: true } },
          lines: { where: { droppedAt: null }, select: { line: { select: { no: true } } } },
          recipients: {
            where: { removedAt: null, id: { not: recipientId } },
            select: { status: true, supplier: { select: { name: true } } },
          },
        },
      },
    },
  })
  // Their reply history: earlier RFQs answered within a day.
  const history = await opsDb.supplierRfqRecipient.findMany({
    where: {
      supplierId: r.supplierId,
      id: { not: r.id },
      sentAt: { not: null },
      repliedAt: { not: null },
    },
    select: { sentAt: true, repliedAt: true },
    take: 50,
  })
  const quick = history.filter(
    (h) => h.repliedAt!.getTime() - h.sentAt!.getTime() < 86_400_000
  ).length
  const others = r.rfq.recipients.filter(
    (x) => x.status === 'quoted' || x.status === 'partial_quote'
  )
  const alternate = await opsDb.contact.findFirst({
    where: {
      companyId: r.supplierId,
      sourceKind: 'verified_on_page',
      status: 'active',
      email: { not: null },
      ...(r.contactId ? { id: { not: r.contactId } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    select: { email: true },
  })
  const owner = await opsDb.user.findFirst({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const lineNos = r.rfq.lines.map((l) => l.line.no).sort((a, b) => a - b)
  const tz = r.supplierTimezone ?? tzForCountry(r.supplier.country)
  const reasons = [
    quick
      ? `${r.supplier.name} replied in under a day on ${quick} earlier RFQ${quick === 1 ? '' : 's'}.`
      : `${r.supplier.name}: ${r.chasersSent} chasers sent with no reply.`,
    others.length
      ? `${others.map((o) => o.supplier.name).join(', ')} ${others.length === 1 ? 'has' : 'have'} quoted on ${r.rfq.ref}.`
      : `No other supplier has quoted ${r.rfq.ref} yet.`,
  ]
  const timeline = [
    ...(r.sentAt
      ? [{ date: r.sentAt.toISOString(), label: 'RFQ sent from purchase@', sub: null }]
      : []),
    ...(r.replyBy ? [{ date: r.replyBy.toISOString(), label: 'Reply-by', sub: null }] : []),
    ...r.chasers.map((c) => ({
      date: c.dueAt.toISOString(),
      label: `Chaser ${c.n} sent${c.n === r.chasersSent ? ' · no reply' : ''}`,
      sub: localTimeLabel(c.dueAt, tz),
    })),
  ]
  const preview: RfqMessagesPreview = {
    variant: 'escalate',
    rfqId: r.rfq.id,
    rfqRef: r.rfq.ref,
    enquiryId: r.rfq.enquiryId,
    enquiryRef: r.rfq.enquiry.ref,
    groupName: r.rfq.tradeGroup?.name ?? null,
    n: null,
    rows: [],
    sample: null,
    undoMinutes: 0,
    allPassed: true,
    cause: null,
    untouched: [],
    effect: [],
    answer: null,
    escalation: {
      recipientId: r.id,
      supplierId: r.supplier.id,
      supplier: r.supplier.name,
      phone: r.contact?.phone ?? r.supplier.phone ?? null,
      alternate:
        alternate?.email && r.contact?.email
          ? { email: alternate.email, from: r.contact.email }
          : alternate?.email
            ? { email: alternate.email, from: '' }
            : null,
      linesLabel: `line${lineNos.length === 1 ? '' : 's'} ${lineNos.join(', ')} (${r.rfq.ref.split('-').pop()})`,
      timeline,
    },
  }
  return {
    variant: 'escalate',
    recipientId: r.id,
    rfqId: r.rfq.id,
    enquiryId: r.rfq.enquiryId,
    rfqRef: r.rfq.ref,
    preview,
    reasons,
    ownerId: owner?.id ?? null,
  }
}

function escalationOptions(o: EscalateIn): ProposalOption[] {
  const e = o.preview.escalation!
  return [
    {
      key: 'call',
      label: 'Call them',
      consequence: e.phone
        ? `${e.phone} from the profile`
        : 'No phone on the profile; the task says so',
    },
    ...(e.alternate
      ? [
          {
            key: 'other_contact',
            label: 'Try another contact',
            consequence: `${e.alternate.from ? `${e.alternate.from.split('@')[0]}@ → ` : ''}${e.alternate.email}, found on their contact page`,
          },
        ]
      : []),
    {
      key: 'drop',
      label: 'Drop from this RFQ, ask another supplier',
      consequence: `Find suppliers for ${e.linesLabel}`,
    },
  ]
}

/** Chaser rows of (rfq, n) for the recipients on the card: planned/proposed → `to`. */
async function moveChasers(
  tx: Prisma.TransactionClient,
  rfqId: string,
  n: number,
  from: string[],
  to: 'proposed' | 'scheduled',
  actionId: string | null
): Promise<void> {
  await setChaserStatus(
    tx,
    { rfqId, n, status: { in: from } },
    { status: to, ...(actionId ? { actionId } : {}) }
  )
}

const definition: ActionDefinition<ChaseInput, ChaseOut> = {
  key: 'chase_suppliers',
  group: 'sourcing',
  aiPurpose: 'other',
  external: true,
  concurrencyGroup: 'sourcing',
  surface: 'review',
  batchable: true,

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    if (request.subjectType === 'supplier_rfq_recipient') {
      const input = await gatherEscalation(request.subjectId)
      return { input, versions: { recipient: request.subjectId, escalate: 1 } }
    }
    const n = nOf(request)
    if (!(n >= 1 && n <= 3)) throw new SafeError('A chaser is 1, 2 or 3.')
    const key = chaserKey(request.subjectId, n)
    const preview = await chaserPreview(request.subjectId, n)
    return {
      input: { variant: 'chase', rfqId: request.subjectId, n, key, preview },
      versions: { rfq: request.subjectId, n, drafts: await draftsVersion(key) },
    }
  },

  async propose(input) {
    return {
      ok: true,
      out: input,
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out) {
    if (out.variant === 'escalate') {
      const checks: Check[] = [
        { label: 'Chasers stop whichever you choose', status: 'pass' },
        out.preview.escalation?.phone
          ? { label: 'Phone on the profile', status: 'pass', detail: out.preview.escalation.phone }
          : { label: 'Phone on the profile', status: 'warn', detail: 'None on record' },
      ]
      return { out, checks, confidence: 'likely' }
    }
    const p = out.preview
    const k = p.rows.length
    const failing = p.rows.filter((r) => !r.passed)
    const checks: Check[] = [
      failing.length
        ? {
            label: 'Identifier check clear on all',
            status: 'fail',
            detail: `Not passed for ${failing.map((r) => r.supplier).join(', ')}`,
          }
        : { label: `Identifier check clear on all ${k}`, status: 'pass' },
      { label: 'In each supplier’s own thread, from purchase@', status: 'pass' },
      { label: `Chaser ${p.n} of at most 3`, status: 'pass' },
    ]
    const away = p.rows.filter((r) => r.deferredUntil)
    if (away.length)
      checks.push({
        label: `${away.length} out of office: waits for the return`,
        status: 'warn',
        detail: away
          .map((r) => longDate(r.deferredUntil!).replace(/ (\w{3})\w*$/, ' $1'))
          .join(', '),
      })
    return {
      out,
      checks,
      confidence: failing.length || !k ? 'unsure' : 'sure',
      ...(failing.length
        ? { unsure: [{ field: 'identifier', why: 'An identifier check has not passed' }] }
        : {}),
    }
  },

  toProposal(v): ProposalDraft {
    const o = v.out
    if (o.variant === 'escalate') {
      const sent = o.preview.escalation!.timeline.filter((t) => t.label.startsWith('Chaser')).length
      return {
        headline: `${sent || 3} chasers, no reply. What next?`,
        reasons: o.reasons.map((text) => ({ text })),
        preview: { messages: o.preview } as never,
        checks: v.checks,
        confidence: v.confidence,
        options: escalationOptions(o),
        onApproveText: 'a call task goes to Krishan on Today; chasers stop.',
      }
    }
    const p = o.preview
    const k = p.rows.length
    return {
      headline: `Chase ${k} supplier${k === 1 ? '' : 's'} on ${p.rfqRef} · chaser ${p.n}.`,
      reasons: [
        { text: `${p.groupName ?? 'RFQ'}: reply-by passed with no reply` },
        { text: `Chaser ${p.n} of at most 3, in each supplier’s own thread` },
      ],
      preview: { messages: p } as never,
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.unsure?.[0]?.why ?? null,
      onApproveText: `undo bar for ${p.undoMinutes} minutes, then each chaser waits for its supplier’s morning (never a Friday afternoon or the weekend). A reply stops the rest.`,
    }
  },

  async onProposed(tx, v, ctx) {
    const o = v.out
    if (o.variant === 'chase') {
      await moveChasers(tx, o.rfqId, o.n, ['planned'], 'proposed', ctx.actionId)
      return { note: `${o.preview.rfqRef} chaser ${o.n} waiting for approval` }
    }
    // Escalation: the Owner's task now (Today), the recipient marked escalated, planned chasers cancelled.
    const taskId = await createChaseTask(tx, {
      title: `Decide on ${o.preview.escalation!.supplier} for ${o.rfqRef}: 3 chasers, no reply`,
      kind: 'follow_up',
      ownerId: o.ownerId,
      enquiryId: o.enquiryId,
      recipientId: o.recipientId,
      actionId: ctx.actionId,
      dueAt: endOfDubaiDay(new Date()),
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
        enquiryId: o.enquiryId,
        subjectType: 'supplier_rfq_recipient',
        subjectId: o.recipientId,
        changes: [
          { field: 'escalatedAt', before: null, after: new Date().toISOString(), kind: 'status' },
        ],
        note: 'Escalated to the Owner · Today',
      },
      (t) =>
        t.supplierRfqRecipient.update({
          where: { id: o.recipientId },
          data: { escalatedAt: new Date(), escalationTaskId: taskId, nextChaseAt: null },
        })
    )
    await setChaserStatus(
      tx,
      { recipientId: o.recipientId, status: 'planned' },
      { status: 'cancelled', skipReason: 'Escalated' }
    )
    return { note: 'Escalated to the Owner' }
  },

  // Do and tell: no person approved; the drafts are scheduled with the undo window.
  async effect(tx, v, ctx) {
    const o = v.out
    if (o.variant === 'escalate') return applyEscalation(tx, o, ctx.chosenOption ?? 'call', ctx)
    const ids = await currentDraftIds(o.key, 'supplier_chaser', tx)
    if (!ids.length) throw new SafeError(`${o.preview.rfqRef} chaser ${o.n} has no draft to send.`)
    const undo = await undoMinutesTx(tx)
    const emit = await scheduleFollowUpsTx(tx, {
      outboundIds: ids,
      actionId: ctx.actionId,
      basisHash: null,
      now: new Date(),
      undoMinutes: undo,
    })
    await moveChasers(tx, o.rfqId, o.n, ['planned', 'proposed'], 'scheduled', ctx.actionId)
    return { note: `Chaser ${o.n} scheduled for ${ids.length}`, undoable: false, emit }
  },

  sendsMany: (v) => v.out.variant === 'chase',

  async scheduleMany(v, ctx) {
    const o = v.out
    if (o.variant !== 'chase') throw new SafeError('Choose what to do with this supplier.')
    return scheduleFollowUps({
      outboundIds: await currentDraftIds(o.key, 'supplier_chaser'),
      actionId: ctx.actionId,
      basisHash: ctx.basisHash,
      decidedById: ctx.decidedById,
      now: ctx.now,
      onScheduled: (tx) =>
        moveChasers(tx, o.rfqId, o.n, ['planned', 'proposed'], 'scheduled', ctx.actionId),
    })
  },

  async unscheduleMany(action, now) {
    const o = action.output
    if (o.variant !== 'chase') return
    await unscheduleFollowUps(action.id, now, async (tx, copies) => {
      for (const c of copies)
        if (c.recipientId)
          await setChaserStatus(
            tx,
            { recipientId: c.recipientId, n: o.n, status: 'scheduled' },
            { status: 'proposed', outboundId: c.to }
          )
    })
  },

  async onOutboundSettled(tx, row, action): Promise<EffectEvent[] | undefined> {
    const o = action.output
    if (o.variant !== 'chase' || !row.subjectId) return undefined
    if (row.status === 'sent') {
      const sentAt = row.sentAt ?? new Date()
      const r = await tx.supplierRfqRecipient.findUniqueOrThrow({
        where: { id: row.subjectId },
        select: { chasersSent: true, rfq: { select: { enquiryId: true } } },
      })
      await writeTracked(
        tx,
        {
          actor: { kind: 'system' },
          actionId: action.id,
          enquiryId: r.rfq.enquiryId,
          subjectType: 'supplier_rfq_recipient',
          subjectId: row.subjectId,
          changes: [
            {
              field: 'chasersSent',
              before: String(r.chasersSent),
              after: String(Math.max(r.chasersSent, o.n)),
              kind: 'supplier',
            },
          ],
          note: `Chaser ${o.n} sent`,
        },
        (t) =>
          t.supplierRfqRecipient.update({
            where: { id: row.subjectId! },
            data: { chasersSent: Math.max(r.chasersSent, o.n), lastChasedAt: sentAt },
          })
      )
      await setChaserStatus(
        tx,
        { recipientId: row.subjectId, n: o.n },
        { status: 'sent', outboundId: row.outboundId, dueAt: sentAt }
      )
      return [
        {
          name: 'ops/rfq.recipient.changed',
          id: `chaser-sent:${row.outboundId}`,
          data: { rfqId: o.rfqId },
        },
      ]
    }
    if (row.status === 'failed' || row.status === 'superseded' || row.status === 'unknown')
      await setChaserStatus(
        tx,
        { recipientId: row.subjectId, n: o.n, status: 'scheduled' },
        { status: 'cancelled', skipReason: `Not sent (${row.status})` }
      )
    return undefined
  },

  async guardrailContext(request) {
    if (request.subjectType === 'supplier_rfq_recipient')
      return { firstChaserApproved: false, chasersSent: 0 }
    const n = nOf(request)
    // The most chasers any supplier on this card already had: a card can never carry a fourth.
    const onCard = await opsDb.rfqChaser.findMany({
      // The suppliers this card is for: its chaser rows still waiting (another supplier's sent chaser n is not).
      where: { rfqId: request.subjectId, n, status: { in: ['planned', 'proposed'] } },
      select: { recipient: { select: { chasersSent: true } } },
    })
    const sent = Math.max(n - 1, ...onCard.map((c) => c.recipient.chasersSent))
    const [approved, rules] = await Promise.all([
      opsDb.assistantAction.count({
        where: {
          actionKey: 'chase_suppliers',
          subjectType: 'supplier_rfq',
          subjectId: request.subjectId,
          decidedById: { not: null },
          state: { in: ['queued', 'done'] },
        },
      }),
      chaserRules(),
    ])
    return { firstChaserApproved: approved > 0, chasersSent: sent, maxChasers: rules.max }
  },

  async currentVersions(request) {
    if (request.subjectType === 'supplier_rfq_recipient')
      return { recipient: request.subjectId, escalate: 1 }
    const n = nOf(request)
    return {
      rfq: request.subjectId,
      n,
      drafts: await draftsVersion(chaserKey(request.subjectId, n)),
    }
  },
}

function endOfDubaiDay(now: Date): Date {
  const d = new Date(now.getTime() + 4 * 3_600_000)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 19, 59, 0))
}

/**
 * The escalation choice (board 138). Every option stops the chasers and closes the "decide" task.
 *   call           a call task for the Owner on Today, with the phone
 *   other_contact  the recipient's contact becomes the verified address on their own site; a task to write to it
 *                  (a person sends the first email to anyone new)
 *   drop           the supplier is withdrawn from this RFQ (a no-reply still counts in their reply rate) and
 *                  supplier research (#11) is asked for the enquiry
 */
async function applyEscalation(
  tx: Prisma.TransactionClient,
  o: EscalateIn,
  choice: string,
  ctx: { actionId: string; decidedById?: string | null }
) {
  const e = o.preview.escalation!
  const actor = ctx.decidedById
    ? { kind: 'user' as const, id: ctx.decidedById }
    : { kind: 'assistant' as const }
  await setChaserStatus(
    tx,
    { recipientId: o.recipientId, status: { in: ['planned', 'proposed'] } },
    { status: 'cancelled', skipReason: 'Escalated' }
  )
  const r = await tx.supplierRfqRecipient.findUniqueOrThrow({
    where: { id: o.recipientId },
    select: { escalationTaskId: true, contactId: true },
  })
  if (r.escalationTaskId) await closeChaseTask(tx, r.escalationTaskId)
  const emit: EffectEvent[] = []
  if (choice === 'call') {
    await createChaseTask(tx, {
      title: `Call ${e.supplier} about ${o.rfqRef}${e.phone ? ` · ${e.phone}` : ''}`,
      kind: 'call',
      ownerId: o.ownerId,
      enquiryId: o.enquiryId,
      recipientId: o.recipientId,
      actionId: ctx.actionId,
      dueAt: endOfDubaiDay(new Date()),
    })
  } else if (choice === 'other_contact' && e.alternate) {
    const c = await tx.contact.findFirst({
      where: { companyId: e.supplierId, email: { equals: e.alternate.email, mode: 'insensitive' } },
      select: { id: true },
    })
    if (c)
      await writeTracked(
        tx,
        {
          actor,
          actionId: ctx.actionId,
          enquiryId: o.enquiryId,
          subjectType: 'supplier_rfq_recipient',
          subjectId: o.recipientId,
          changes: [{ field: 'contactId', before: r.contactId, after: c.id, kind: 'contact' }],
          note: `Next messages go to ${e.alternate.email}`,
        },
        (t) =>
          t.supplierRfqRecipient.update({ where: { id: o.recipientId }, data: { contactId: c.id } })
      )
    await createChaseTask(tx, {
      title: `Write to ${e.alternate.email} at ${e.supplier} about ${o.rfqRef}`,
      kind: 'follow_up',
      ownerId: o.ownerId,
      enquiryId: o.enquiryId,
      recipientId: o.recipientId,
      actionId: ctx.actionId,
      dueAt: endOfDubaiDay(new Date()),
    })
  } else if (choice === 'drop') {
    await transitionRecipient(tx, o.recipientId, 'withdrawn', {
      actor,
      actionId: ctx.actionId,
      // A no-reply still counts as a no-reply: this supplier stays in its statistics.
      data: { withdrawnAt: new Date(), excludedFromStats: false },
    })
    const ev = actionRequestEvent({
      actionKey: 'research_suppliers',
      subjectType: 'enquiry',
      subjectId: o.enquiryId,
      enquiryId: o.enquiryId,
      trigger: 'chaser.escalated',
      origin: 'live',
      sourceVersion: `escalated:${o.recipientId}`,
    })
    emit.push({
      name: ev.name,
      id: ev.id,
      data: JSON.parse(JSON.stringify(ev.data)) as EffectEvent['data'],
    })
  }
  return { note: `Escalation: ${choice}`, undoable: false, emit }
}

registerAction(definition)
export default definition
