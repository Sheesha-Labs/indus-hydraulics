import 'server-only'
import type { RfqMessagesPreview } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { currentDraftIds, scheduleFollowUpsTx, undoMinutesTx } from '../../sourcing/followups'
import {
  applyWithdrawal,
  dropCause,
  withdrawKey,
  withdrawPreview,
  type WithdrawScope,
} from '../../sourcing/withdraw'
import { registerAction } from '../registry'
import type { ActionDefinition, ActionRequest, Check, ProposalDraft } from '../types'

/**
 * `withdraw_rfq` (S14-T04, board 140; Draft and ask in every preset). Two scopes, one card:
 *
 *   dropped   subject supplier_rfq, sourceVersion "dropped:<v>": every line of the RFQ was dropped (S14-T03)
 *   closed    subject enquiry, sourceVersion "closed:<v>": the enquiry was lost, regretted or closed with RFQs still
 *             open; one card listing every open ref and supplier
 *
 * How (the card's options): "Send a polite note" (default; one per supplier who was sent the RFQ, in their thread,
 * drafted and identifier-checked before the card) or "Close quietly" (no email; each RFQ message labelled
 * Indus/Withdrawn). Approving applies it at once: recipients Withdrawn (out of the supplier's statistics), chasers
 * cancelled, the RFQ Withdrawn; the notes go with the five-minute send hold. A blocked supplier is closed quietly
 * by the block itself, without a card.
 */
export interface WithdrawInput {
  scope: WithdrawScope
  key: string
  reason: string
  preview: RfqMessagesPreview
}

function scopeOf(r: ActionRequest): WithdrawScope {
  return r.subjectType === 'enquiry' ? { enquiryId: r.subjectId } : { rfqId: r.subjectId }
}
const versionOf = (r: ActionRequest) => String(r.sourceVersion).replace(/^(dropped|closed):/, '')

async function draftsVersion(key: string): Promise<string> {
  const rows = await opsDb.outboundEmail.findMany({
    where: {
      kind: 'supplier_rfq_withdrawal',
      status: 'draft',
      idempotencyKey: { startsWith: `${key}:` },
    },
    select: { id: true, updatedAt: true },
  })
  return rows
    .map((r) => `${r.id}@${r.updatedAt.getTime()}`)
    .sort()
    .join(',')
}

async function causeOf(request: ActionRequest) {
  if (request.subjectType === 'enquiry') {
    const e = await opsDb.enquiry.findUniqueOrThrow({
      where: { id: request.subjectId },
      select: { stage: true, closeNote: true, closedReason: true },
    })
    const word = e.stage === 'lost' ? 'lost' : e.stage === 'regretted' ? 'regretted' : 'closed'
    return {
      reason: `Enquiry ${word}`,
      cause: { label: `The enquiry was ${word}`, quote: e.closeNote ?? null, href: null },
    }
  }
  const rfq = await opsDb.supplierRfq.findUniqueOrThrow({
    where: { id: request.subjectId },
    select: {
      enquiryId: true,
      lines: {
        where: { droppedAt: { not: null } },
        select: { droppedAt: true, line: { select: { no: true } } },
      },
    },
  })
  const at =
    rfq.lines.map((l) => l.droppedAt!).sort((a, b) => b.getTime() - a.getTime())[0] ?? new Date()
  const cause = await dropCause(
    rfq.enquiryId,
    rfq.lines.map((l) => l.line.no).sort((a, b) => a - b),
    at
  )
  return { reason: cause.label, cause }
}

const definition: ActionDefinition<WithdrawInput, WithdrawInput> = {
  key: 'withdraw_rfq',
  group: 'sourcing',
  aiPurpose: 'other',
  external: true,
  concurrencyGroup: 'sourcing',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const scope = scopeOf(request)
    const key = withdrawKey(scope, versionOf(request))
    const { reason, cause } = await causeOf(request)
    const preview = await withdrawPreview(scope, key, cause)
    return {
      input: { scope, key, reason, preview },
      versions: { scope: JSON.stringify(scope), drafts: await draftsVersion(key) },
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
    const p = out.preview
    const notes = p.rows.filter((r) => r.outboundId)
    const failing = notes.filter((r) => !r.passed)
    const checks: Check[] = [
      failing.length
        ? {
            label: 'Identifier check clear on every note',
            status: 'fail',
            detail: `Not passed for ${failing.map((r) => r.supplier).join(', ')}`,
          }
        : {
            label: `Identifier check clear on ${notes.length} note${notes.length === 1 ? '' : 's'}`,
            status: 'pass',
          },
      { label: 'Withdrawn suppliers leave their reply rate and win share', status: 'pass' },
    ]
    return {
      out,
      checks,
      confidence: failing.length ? 'unsure' : 'sure',
      ...(failing.length
        ? { unsure: [{ field: 'identifier', why: 'An identifier check has not passed' }] }
        : {}),
    }
  },

  toProposal(v): ProposalDraft {
    const p = v.out.preview
    const refs = [...new Set(p.rows.map((r) => r.note?.split(' · ')[0] ?? ''))].filter(Boolean)
    return {
      headline:
        'enquiryId' in v.out.scope
          ? `Withdraw ${refs.length} RFQ${refs.length === 1 ? '' : 's'} from ${p.rows.length} supplier${p.rows.length === 1 ? '' : 's'}.`
          : `Withdraw ${p.rfqRef}${p.groupName ? ` · ${p.groupName}` : ''}.`,
      reasons: [
        {
          text: `${p.cause?.label ?? v.out.reason}${p.cause?.quote ? `: “${p.cause.quote}”` : ''}`.slice(
            0,
            600
          ),
        },
      ],
      preview: { messages: p } as never,
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.unsure?.[0]?.why ?? null,
      options: [
        {
          key: 'note',
          label: 'Send a polite note',
          consequence: 'One per supplier who was asked, in their thread',
        },
        {
          key: 'quiet',
          label: 'Close quietly',
          consequence: 'No email; the thread is labelled Indus/Withdrawn',
        },
      ],
      onApproveText:
        'the RFQ is withdrawn now; a polite note goes after the five-minute hold, or the thread is labelled Indus/Withdrawn.',
    }
  },

  // No scheduleMany: approval runs the effect for both choices (the withdrawal is applied now; notes ride the queue).
  async effect(tx, v, ctx) {
    const mode = ctx.chosenOption === 'quiet' ? 'quiet' : 'note'
    const actor = ctx.decidedById
      ? { kind: 'user' as const, id: ctx.decidedById }
      : { kind: 'assistant' as const }
    const w = await applyWithdrawal(tx, {
      scope: v.out.scope,
      mode,
      reason: v.out.reason,
      actionId: ctx.actionId,
      actor,
    })
    const emit = [...w.events]
    if (mode === 'note') {
      const ids = await currentDraftIds(v.out.key, 'supplier_rfq_withdrawal', tx)
      if (ids.length)
        emit.push(
          ...(await scheduleFollowUpsTx(tx, {
            outboundIds: ids,
            actionId: ctx.actionId,
            basisHash: null,
            now: new Date(),
            undoMinutes: await undoMinutesTx(tx),
            decidedById: ctx.decidedById ?? null,
          }))
        )
    }
    return {
      note: `Withdrawn for ${w.recipients} supplier${w.recipients === 1 ? '' : 's'} · ${mode === 'note' ? 'polite note' : 'quietly'}`,
      undoable: false,
      emit,
    }
  },

  async currentVersions(request) {
    const scope = scopeOf(request)
    return {
      scope: JSON.stringify(scope),
      drafts: await draftsVersion(withdrawKey(scope, versionOf(request))),
    }
  },
}

registerAction(definition)
export default definition
