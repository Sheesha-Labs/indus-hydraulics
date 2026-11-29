import 'server-only'
import { opsDb } from '@indus/ops-db'
import {
  scheduleRfqSends,
  sendPlan,
  unscheduleRfqSends,
  type SendPlan,
} from '../../sourcing/schedule-rfq-sends'
import { transitionRecipient } from '../../sourcing/recipient-transition'
import { registerAction } from '../registry'
import { writeTracked } from '../write-tracked'
import type { ActionDefinition, Check, EffectEvent, ProposalDraft } from '../types'
import type { $Enums, Prisma } from '@indus/ops-db'

/** Moves the RFQ's own status (draft → awaiting_approval at the card, scheduled → sent at the first send), tracked. */
async function moveRfq(
  tx: Prisma.TransactionClient,
  rfqId: string,
  from: $Enums.RfqStatus,
  to: $Enums.RfqStatus,
  at: { actionId: string; enquiryId: string; actor: { kind: $Enums.ActorKind } }
): Promise<void> {
  const cur = await tx.supplierRfq.findUnique({ where: { id: rfqId }, select: { status: true } })
  if (cur?.status !== from) return
  await writeTracked(
    tx,
    {
      actor: at.actor,
      actionId: at.actionId,
      enquiryId: at.enquiryId,
      subjectType: 'supplier_rfq',
      subjectId: rfqId,
      changes: [{ field: 'status', before: from, after: to, kind: 'status' }],
    },
    (t) => t.supplierRfq.updateMany({ where: { id: rfqId, status: from }, data: { status: to } })
  )
}

/**
 * Action #12 `send_supplier_rfqs` (S12-T05, boards 136 and 105; seeded Draft and ask). One card per IH-RFQ ref —
 * never across refs, and never a client quotation in the batch. The drafts were written by ops.rfq.draft; this card
 * shows the send plan (supplier-local times, From purchase@ and Cc sales@, currency, first contact, the cap left)
 * and its checks (identifier clear on every exact draft, reply-by, cap). Approving schedules every draft at once
 * with one five-minute undo (scheduleMany); the action waits in `queued` until each email has settled, and each
 * settled row moves its recipient (sent) and the RFQ (sent at the first). Nothing is ever resent automatically.
 */
export type SendRfqsInput = SendPlan
export type SendRfqsOut = SendPlan

const definition: ActionDefinition<SendRfqsInput, SendRfqsOut> = {
  key: 'send_supplier_rfqs',
  group: 'sourcing',
  aiPurpose: 'other',
  external: true,
  concurrencyGroup: 'sourcing',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const plan = await sendPlan(request.subjectId)
    const rows = await opsDb.outboundEmail.findMany({
      where: { id: { in: plan.rows.map((r) => r.outboundId).filter((x): x is string => !!x) } },
      select: { id: true, updatedAt: true },
    })
    return {
      input: plan,
      versions: {
        rfq: plan.rfqId,
        drafts: rows
          .map((r) => `${r.id}@${r.updatedAt.getTime()}`)
          .sort()
          .join(','),
      },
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
    const k = out.rows.length
    const failing = out.rows.filter((r) => !r.passed)
    const checks: Check[] = [
      failing.length
        ? {
            label: 'Identifier check clear on all',
            status: 'fail',
            detail: `Not passed for ${failing.map((r) => r.supplier).join(', ')}`,
          }
        : { label: `Identifier check clear on all ${k}`, status: 'pass' },
      out.replyBy
        ? { label: `Reply-by set on all ${k}`, status: 'pass', detail: out.replyBy }
        : { label: 'Reply-by set', status: 'warn', detail: 'No reply-by on the RFQ' },
      out.capLeft >= k
        ? {
            label: `${out.mailbox ?? 'purchase@'} has ${out.capLeft} of ${out.cap} sends left today`,
            status: 'pass',
          }
        : {
            label: `${out.mailbox ?? 'purchase@'} has ${out.capLeft} of ${out.cap} sends left today`,
            status: 'warn',
            detail: 'The rest wait for the 04:00 GST reset; nothing moves to sales@',
          },
    ]
    for (const s of out.firstContacts)
      checks.push({
        label: `First email to ${s}`,
        status: 'warn',
        detail: 'A person approves every first email',
      })
    return {
      out,
      checks,
      confidence: failing.length || !k ? 'unsure' : out.firstContacts.length ? 'likely' : 'sure',
      ...(failing.length
        ? { unsure: [{ field: 'identifier', why: 'An identifier check has not passed' }] }
        : {}),
    }
  },

  toProposal(v): ProposalDraft {
    const o = v.out
    const k = o.rows.length
    const now = o.rows
      .filter((r) => r.sendLabel.startsWith('Now'))
      .map((r) => r.supplier.split(' ')[0])
    return {
      headline: `Send ${o.rfqRef} (${o.groupName.toLowerCase()}, ${o.lineCount} line${o.lineCount === 1 ? '' : 's'}) to ${k} supplier${k === 1 ? '' : 's'}.`,
      reasons: [
        {
          text: `${o.groupName}: ${o.lineCount} line${o.lineCount === 1 ? '' : 's'} under one ref for every supplier`,
        },
        ...(o.replyBy ? [{ text: `Reply by ${o.replyBy}, from the reply-by rule` }] : []),
      ],
      preview: {
        type: 'send_supplier_rfqs',
        plan: o as unknown as Record<string, unknown>,
      } as never,
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.unsure?.[0]?.why ?? null,
      onApproveText: `undo bar for ${o.undoMinutes} minutes, then ${now.length ? `${now.join(', ')} send${now.length === 1 ? 's' : ''}` : 'each email waits for its supplier’s morning'}; the others are Scheduled and appear in the tracker. Each message is filed under Indus/RFQ in Gmail.`,
    }
  },

  async onProposed(tx, v, ctx) {
    await moveRfq(tx, v.out.rfqId, 'draft', 'awaiting_approval', {
      actionId: ctx.actionId,
      enquiryId: v.out.enquiryId,
      actor: { kind: 'assistant' },
    })
    const drafts = await tx.supplierRfqRecipient.findMany({
      where: { id: { in: v.out.rows.map((r) => r.recipientId) }, status: 'draft' },
      select: { id: true },
    })
    for (const r of drafts)
      await transitionRecipient(tx, r.id, 'awaiting_approval', {
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
      })
    return { note: `${v.out.rfqRef} waiting for approval` }
  },

  // Never called: approval goes through scheduleMany (one approval, many emails).
  async effect() {
    return { note: 'Scheduled by the approval', undoable: false }
  },

  async scheduleMany(v, ctx) {
    return scheduleRfqSends({
      rfqId: v.out.rfqId,
      actionId: ctx.actionId,
      basisHash: ctx.basisHash,
      decidedById: ctx.decidedById,
      now: ctx.now,
    })
  },

  async unscheduleMany(action, now) {
    await unscheduleRfqSends(action.id, now)
  },

  async onOutboundSettled(tx, row, action): Promise<EffectEvent[] | undefined> {
    if (!row.subjectId) return undefined
    if (row.status === 'sent') {
      const sentRow = await tx.outboundEmail.findUnique({
        where: { id: row.outboundId },
        select: { threadId: true },
      })
      await transitionRecipient(tx, row.subjectId, 'sent', {
        ctx: { mailboxLive: true },
        actor: { kind: 'system' },
        actionId: action.id,
        data: {
          sentAt: row.sentAt ?? new Date(),
          ...(sentRow?.threadId ? { threadId: sentRow.threadId } : {}),
        },
      })
      const r = await tx.supplierRfqRecipient.findUniqueOrThrow({
        where: { id: row.subjectId },
        select: { supplierId: true },
      })
      await moveRfq(tx, action.output.rfqId, 'scheduled', 'sent', {
        actionId: action.id,
        enquiryId: action.output.enquiryId,
        actor: { kind: 'system' },
      })
      const profile = await tx.supplierProfile.findUnique({
        where: { companyId: r.supplierId },
        select: { firstContactAt: true },
      })
      if (profile && !profile.firstContactAt) {
        const first = row.sentAt ?? new Date()
        await writeTracked(
          tx,
          {
            actor: { kind: 'system' },
            actionId: action.id,
            enquiryId: action.output.enquiryId,
            subjectType: 'company',
            subjectId: r.supplierId,
            changes: [
              {
                field: 'firstContactAt',
                before: null,
                after: first.toISOString(),
                kind: 'supplier',
              },
            ],
          },
          (t) =>
            t.supplierProfile.updateMany({
              where: { companyId: r.supplierId, firstContactAt: null },
              data: { firstContactAt: first },
            })
        )
      }
      return [
        {
          name: 'ops/rfq.sent',
          id: `rfq-sent:${row.outboundId}`,
          data: { outboundId: row.outboundId },
        },
      ]
    }
    if (row.status === 'failed' || row.status === 'superseded' || row.status === 'cancelled') {
      const cur = await tx.supplierRfqRecipient.findUnique({
        where: { id: row.subjectId },
        select: { status: true },
      })
      if (cur?.status === 'scheduled')
        await transitionRecipient(tx, row.subjectId, 'draft', {
          actor: { kind: 'system' },
          actionId: action.id,
          data: { localSendLabel: null, sendAt: null },
        })
    }
    return undefined
  },

  async guardrailContext(request) {
    const first = await opsDb.supplierRfqRecipient.findFirst({
      where: { rfqId: request.subjectId, removedAt: null, firstContact: true },
      select: { supplier: { select: { name: true } } },
    })
    return first
      ? { counterpartyIsNew: true, counterpartyName: first.supplier.name }
      : { counterpartyIsNew: false }
  },

  async currentVersions(request) {
    const recipients = await opsDb.supplierRfqRecipient.findMany({
      where: { rfqId: request.subjectId, removedAt: null },
      select: { id: true },
    })
    const rows = await opsDb.outboundEmail.findMany({
      where: {
        subjectType: 'supplier_rfq_recipient',
        subjectId: { in: recipients.map((r) => r.id) },
        status: 'draft',
      },
      select: { id: true, updatedAt: true },
    })
    return {
      rfq: request.subjectId,
      drafts: rows
        .map((r) => `${r.id}@${r.updatedAt.getTime()}`)
        .sort()
        .join(','),
    }
  },
}

registerAction(definition)
export default definition
