import 'server-only'
import {
  buildFollowUpEmail,
  longDate,
  RECIPIENT_TERMINAL,
  salutation,
  type RecipientStatus,
  type RfqMessagesPreview,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { writeTracked } from '../assistant/write-tracked'
import type { EffectEvent } from '../assistant/types'
import type { ModelCall } from '../identity/check'
import { getSettings } from '../settings/get'
import { setChaserStatus } from './chasers'
import { followUpRows, writeFollowUpDrafts } from './followups'
import { transitionRecipient } from './recipient-transition'

/**
 * Withdrawing RFQs (S14-T04, board 140; ADR-07, ADR-06 labels Indus/* only):
 *
 *   scope           one RFQ whose every line was dropped, or every open RFQ of an enquiry that closed
 *   prepareWithdrawal  the polite note per supplier who was sent the RFQ (template supplier_rfq_withdrawal), in
 *                   their thread, identifier-checked, under the key withdraw:<scope>:<version>
 *   withdrawPreview the card: why (the client email), who, and the effect
 *   applyWithdrawal on approval: every open recipient → Withdrawn (out of the supplier's statistics), chasers
 *                   cancelled, the RFQ → Withdrawn once every recipient is done, how it was withdrawn; the notes go
 *                   with the send hold (note) or the RFQ messages are labelled Indus/Withdrawn (quiet)
 *   quietWithdrawBlocked  a supplier blocked (S10): its sent RFQs closed quietly, no card, "not counted"
 */
export type WithdrawScope = { rfqId: string } | { enquiryId: string }

const SENT: readonly RecipientStatus[] = [
  'sent',
  'opened',
  'auto_reply',
  'no_reply',
  'replied_question',
  'partial_quote',
]

export const withdrawKey = (scope: WithdrawScope, version: string) =>
  'rfqId' in scope
    ? `withdraw:${scope.rfqId}:${version}`
    : `withdraw:e:${scope.enquiryId}:${version}`

async function recipientsOf(scope: WithdrawScope) {
  return opsDb.supplierRfqRecipient.findMany({
    where: {
      removedAt: null,
      status: { notIn: [...RECIPIENT_TERMINAL] },
      rfq:
        'rfqId' in scope
          ? { id: scope.rfqId }
          : {
              enquiryId: scope.enquiryId,
              status: { in: ['sent', 'scheduled', 'awaiting_approval', 'draft'] },
            },
    },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      status: true,
      threadId: true,
      rfqId: true,
      rfq: { select: { ref: true } },
      supplier: { select: { id: true, name: true } },
      contact: { select: { salutation: true, firstName: true, name: true } },
    },
  })
}

export async function prepareWithdrawal(input: {
  scope: WithdrawScope
  version: string
  reasonSentence: string
  deps?: { model?: ModelCall; now?: Date }
}): Promise<{ key: string; drafts: number }> {
  const key = withdrawKey(input.scope, input.version)
  const [template, recipients] = await Promise.all([
    opsDb.emailTemplate.findUnique({ where: { key: 'supplier_rfq_withdrawal' } }),
    recipientsOf(input.scope),
  ])
  if (!template)
    throw new SafeError('The withdrawal wording is missing; add it in Settings › Templates.')
  const items = []
  for (const r of recipients.filter((x) => SENT.includes(x.status as RecipientStatus))) {
    const original = await opsDb.outboundEmail.findFirst({
      where: {
        subjectType: 'supplier_rfq_recipient',
        subjectId: r.id,
        kind: 'supplier_rfq',
        status: 'sent',
      },
      select: { subject: true },
    })
    const email = buildFollowUpEmail({
      subjectTemplate: template.subjectTemplate,
      bodyTemplate: template.bodyTemplate,
      originalSubject: original?.subject ?? null,
      values: {
        salutation: salutation(r.contact),
        reason_sentence: input.reasonSentence,
        rfq_ref: r.rfq.ref,
      },
    })
    if (email.missing.length)
      throw new SafeError(`The withdrawal wording is missing ${email.missing.join(', ')}.`)
    items.push({
      recipientId: r.id,
      subject: email.subject,
      bodyText: email.bodyText,
      bodyHtml: email.bodyHtml,
    })
  }
  const drafts = await writeFollowUpDrafts({
    kind: 'supplier_rfq_withdrawal',
    key,
    items,
    actor: { kind: 'assistant' },
    ...(input.deps?.now ? { now: input.deps.now } : {}),
    ...(input.deps?.model ? { model: input.deps.model } : {}),
  })
  return { key, drafts: drafts.filter((d) => d.outboundId).length }
}

export async function withdrawPreview(
  scope: WithdrawScope,
  key: string,
  cause: { label: string; quote: string | null; href: string | null }
): Promise<RfqMessagesPreview> {
  const recipients = await recipientsOf(scope)
  const first = recipients[0]
  const rfq =
    'rfqId' in scope
      ? await opsDb.supplierRfq.findUniqueOrThrow({
          where: { id: scope.rfqId },
          select: {
            id: true,
            ref: true,
            enquiry: { select: { id: true, ref: true } },
            tradeGroup: { select: { name: true } },
          },
        })
      : null
  const enquiry =
    rfq?.enquiry ??
    (await opsDb.enquiry.findUniqueOrThrow({
      where: { id: (scope as { enquiryId: string }).enquiryId },
      select: { id: true, ref: true },
    }))
  const drafts = await opsDb.outboundEmail.findMany({
    where: {
      kind: 'supplier_rfq_withdrawal',
      status: 'draft',
      idempotencyKey: { startsWith: `${key}:` },
    },
    select: { id: true },
  })
  const rows0 = await followUpRows(drafts.map((d) => d.id))
  const undo = (await getSettings(['undo'] as const))[0].sendWindowMinutes
  const names = [...new Set(recipients.map((r) => r.supplier.name))]
  const refs = [...new Set(recipients.map((r) => r.rfq.ref))]
  const sample = rows0[0]
  return {
    variant: 'withdraw',
    rfqId: rfq?.id ?? null,
    rfqRef: rfq?.ref ?? (refs.length === 1 ? refs[0]! : null),
    enquiryId: enquiry.id,
    enquiryRef: enquiry.ref,
    groupName: rfq?.tradeGroup?.name ?? null,
    n: null,
    rows: recipients.map((r) => {
      const d = rows0.find((x) => x.recipientId === r.id) ?? null
      return {
        recipientId: r.id,
        outboundId: d?.outboundId ?? null,
        supplierId: r.supplier.id,
        supplier: r.supplier.name,
        to: d?.to ?? '',
        sendLabel: '',
        passed: d ? d.passed : true,
        reason: d && !d.passed ? 'The identifier check has not passed for this exact email' : null,
        note: d
          ? `${r.rfq.ref} · a polite note in their thread`
          : `${r.rfq.ref} · not sent yet: closed without an email`,
        deferredUntil: null,
        threadId: r.threadId,
      }
    }),
    sample: sample
      ? {
          from: sample.mailbox ?? '',
          to: sample.to,
          cc: sample.cc,
          subject: sample.subject,
          body: sample.bodyText,
        }
      : null,
    undoMinutes: undo,
    allPassed: rows0.every((r) => r.passed),
    cause,
    untouched: [],
    effect: [
      `RFQ status → Withdrawn for ${recipients.length} supplier${recipients.length === 1 ? '' : 's'}`,
      names.length === 1
        ? `Excluded from ${names[0]}’s reply rate and win share`
        : 'Excluded from each supplier’s reply rate and win share',
      'Chasers cancelled',
      ...(refs.length > 1 ? [`A whole-enquiry withdrawal: ${refs.join(', ')}`] : []),
    ],
    answer: null,
    escalation: null,
  }
}

/**
 * Applies a withdrawal inside the approving transaction. Returns the send and label events for after the commit.
 * The notes (note mode) are scheduled by the caller with the send hold; quiet mode labels each RFQ message.
 */
export async function applyWithdrawal(
  tx: Prisma.TransactionClient,
  input: {
    scope: WithdrawScope
    mode: 'note' | 'quiet'
    reason: string
    actionId: string
    actor: { kind: 'user'; id: string } | { kind: 'assistant' }
    excludedFromStats?: boolean
  }
): Promise<{ events: EffectEvent[]; recipients: number }> {
  const recipients = await tx.supplierRfqRecipient.findMany({
    where: {
      removedAt: null,
      status: { notIn: [...RECIPIENT_TERMINAL] },
      rfq:
        'rfqId' in input.scope ? { id: input.scope.rfqId } : { enquiryId: input.scope.enquiryId },
    },
    select: { id: true, rfqId: true, outboundId: true, status: true },
  })
  const events: EffectEvent[] = []
  const now = new Date()
  for (const r of recipients) {
    await transitionRecipient(tx, r.id, 'withdrawn', {
      actor: input.actor,
      actionId: input.actionId,
      data: {
        withdrawnAt: now,
        excludedFromStats: input.excludedFromStats ?? true,
        nextChaseAt: null,
      },
    })
    await setChaserStatus(
      tx,
      { recipientId: r.id, status: { in: ['planned', 'proposed'] } },
      { status: 'cancelled', skipReason: 'Withdrawn' }
    )
    // A chaser already queued for this supplier stops at the gate (rfq_recipient_open); cancel the ones in their hold.
    const queued = await tx.outboundEmail.findMany({
      where: {
        subjectType: 'supplier_rfq_recipient',
        subjectId: r.id,
        kind: {
          in: ['supplier_rfq', 'supplier_chaser', 'supplier_rfq_change', 'client_answer_share'],
        },
        status: { in: ['scheduled', 'held', 'waiting_for_mailbox'] },
      },
      select: { id: true },
    })
    for (const q of queued) {
      await tx.outboundEmail.updateMany({
        where: { id: q.id, status: { in: ['scheduled', 'held', 'waiting_for_mailbox'] } },
        data: { status: 'cancelled', failureReason: 'Withdrawn' },
      })
      events.push({
        name: 'ops/mail.send.cancelled',
        id: `send-cancelled:${q.id}`,
        data: { outboundId: q.id },
      })
    }
    if (
      input.mode === 'quiet' &&
      r.outboundId &&
      r.status !== 'draft' &&
      r.status !== 'awaiting_approval'
    )
      events.push({
        name: 'ops/rfq.withdrawn',
        id: `rfq-withdrawn:${r.outboundId}`,
        data: { outboundId: r.outboundId },
      })
  }
  const rfqIds = [...new Set(recipients.map((r) => r.rfqId))]
  for (const rfqId of rfqIds) {
    const open = await tx.supplierRfqRecipient.count({
      where: { rfqId, removedAt: null, status: { notIn: [...RECIPIENT_TERMINAL] } },
    })
    if (open) continue
    const cur = await tx.supplierRfq.findUniqueOrThrow({
      where: { id: rfqId },
      select: { status: true },
    })
    await writeTracked(
      tx,
      {
        actor: input.actor,
        actionId: input.actionId,
        subjectType: 'supplier_rfq',
        subjectId: rfqId,
        changes: [{ field: 'status', before: cur.status, after: 'withdrawn', kind: 'status' }],
        note: input.reason,
      },
      (t) =>
        t.supplierRfq.update({
          where: { id: rfqId },
          data: {
            status: 'withdrawn',
            withdrawMode: input.mode,
            withdrawnReason: input.reason,
            withdrawnAt: now,
          },
        })
    )
  }
  return { events, recipients: recipients.length }
}

/**
 * S10 block: the blocked supplier's sent RFQs close quietly for that supplier only (no card beyond the block's own
 * confirmation): Withdrawn and "not counted", chasers stopped. Inside the block's transaction; label events after.
 */
export async function quietWithdrawBlocked(
  tx: Prisma.TransactionClient,
  supplierId: string,
  actor: { kind: 'user'; id: string }
): Promise<EffectEvent[]> {
  const rows = await tx.supplierRfqRecipient.findMany({
    where: { supplierId, removedAt: null, status: { in: [...SENT] } },
    select: { id: true, outboundId: true },
  })
  const events: EffectEvent[] = []
  for (const r of rows) {
    await transitionRecipient(tx, r.id, 'withdrawn', {
      actor,
      data: { withdrawnAt: new Date(), excludedFromStats: true, nextChaseAt: null },
    })
    await setChaserStatus(
      tx,
      { recipientId: r.id, status: { in: ['planned', 'proposed'] } },
      { status: 'cancelled', skipReason: 'Supplier blocked · not counted' }
    )
    if (r.outboundId)
      events.push({
        name: 'ops/rfq.withdrawn',
        id: `rfq-withdrawn:${r.outboundId}`,
        data: { outboundId: r.outboundId },
      })
  }
  return events
}

/** "Client dropped line 10, 19 Nov" with the client's words, for the card's Why. */
export async function dropCause(enquiryId: string, lineNos: readonly number[], at: Date) {
  const last = await opsDb.mailMessage.findFirst({
    where: {
      thread: { enquiryId },
      direction: 'inbound',
      classification: { in: ['client_reply', 'client_enquiry'] },
    },
    orderBy: { sentAt: 'desc' },
    select: { threadId: true, summaryEn: true },
  })
  return {
    label: `Client dropped line${lineNos.length === 1 ? '' : 's'} ${lineNos.join(', ')}, ${longDate(at.toISOString()).replace(/ (\w{3})\w*$/, ' $1')}`,
    quote: last?.summaryEn ?? null,
    href: last ? `/mail/all/${last.threadId}` : null,
  }
}

/** Enquiries lost, regretted or closed with an RFQ still open to someone (ops.chase.schedule asks one card each). */
export async function closedEnquiriesToWithdraw(): Promise<
  Array<{ enquiryId: string; version: string; stage: string }>
> {
  const rows = await opsDb.enquiry.findMany({
    where: {
      stage: { in: ['lost', 'regretted', 'closed'] },
      rfqs: {
        some: {
          status: { in: ['sent', 'scheduled'] },
          recipients: { some: { removedAt: null, status: { notIn: [...RECIPIENT_TERMINAL] } } },
        },
      },
    },
    select: { id: true, stage: true, stageChangedAt: true },
    take: 50,
  })
  return rows.map((e) => ({
    enquiryId: e.id,
    stage: e.stage,
    version: String(e.stageChangedAt?.getTime() ?? 0),
  }))
}

export const CLOSED_REASON: Readonly<Record<string, string>> = {
  lost: 'The enquiry has been closed by our client.',
  regretted: 'We are not able to take this enquiry further.',
  closed: 'The enquiry has been closed by our client.',
}
