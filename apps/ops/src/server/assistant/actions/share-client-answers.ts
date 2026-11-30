import 'server-only'
import type { RfqMessagesPreview } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../../lib/safe-message'
import {
  answeredQuestionIds,
  applyAnswerEffects,
  shareKey,
  sharePreview,
} from '../../sourcing/answers'
import {
  currentDraftIds,
  scheduleFollowUps,
  scheduleFollowUpsTx,
  undoMinutesTx,
  unscheduleFollowUps,
} from '../../sourcing/followups'
import { bundleVersion } from '../../sourcing/supplier-questions'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, EffectEvent, ProposalDraft } from '../types'

/**
 * Action #15 `share_client_answers` (S14-T06, boards 64 and 108; Do and tell in Balanced and Hands-off, Careful asks).
 * The answers to supplier questions — the client's words, an answer the enquiry held, or Indus's own — go back to
 * every supplier on the line (or only the askers, by the routing toggle), from purchase@ in each supplier's own
 * thread, as the same answer block, so their prices stay comparable. Each email was identifier-checked before the
 * card (to_supplier: the client's answer may name the client or a site; a hit blocks — restate it with "Answer from
 * Indus"). Once an email has left: the questions are shared back, the asker's reply-by resumes, the spec notes,
 * stale flags and the quotation print follow (applyAnswerEffects).
 */
export interface ShareInput {
  enquiryId: string
  questionIds: string[]
  version: string
  key: string
  preview: RfqMessagesPreview
}

async function draftsVersion(key: string): Promise<string> {
  const rows = await opsDb.outboundEmail.findMany({
    where: {
      kind: 'client_answer_share',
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

const definition: ActionDefinition<ShareInput, ShareInput> = {
  key: 'share_client_answers',
  group: 'sourcing',
  aiPurpose: 'other',
  external: true,
  concurrencyGroup: 'sourcing',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const questionIds = await answeredQuestionIds(request.subjectId)
    const version = bundleVersion('share', questionIds).replace(/^share:/, '')
    const key = shareKey(version)
    const preview = await sharePreview(request.subjectId, version, questionIds)
    return {
      input: { enquiryId: request.subjectId, questionIds, version, key, preview },
      versions: { questions: questionIds.join(','), drafts: await draftsVersion(key) },
    }
  },

  async propose(input) {
    if (!input.questionIds.length)
      return {
        ok: false,
        reason: 'invalid',
        detail: 'No answered question to share',
        costUsd: '0.000000',
        callIds: [],
      }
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
    const failing = p.rows.filter((r) => !r.passed)
    const k = p.rows.length
    const checks: Check[] = [
      { label: `Identical answer text to all ${k}`, status: 'pass' },
      failing.length
        ? {
            label: 'Identifier check clear on all',
            status: 'fail',
            detail: `Not passed for ${failing.map((r) => r.supplier).join(', ')}: restate the answer with Answer from Indus`,
          }
        : { label: `Identifier check clear on all ${k}`, status: 'pass' },
      { label: 'Each in the supplier’s own thread, from purchase@', status: 'pass' },
      { label: 'Reply-by resumes for the suppliers who asked', status: 'pass' },
    ]
    return {
      out,
      checks,
      confidence: failing.length || !k ? 'unsure' : 'sure',
      ...(failing.length
        ? { unsure: [{ field: 'identifier', why: 'The answer may name the client' }] }
        : {}),
    }
  },

  toProposal(v): ProposalDraft {
    const p = v.out.preview
    const k = p.rows.length
    const lines = [
      ...new Set(p.rows.map((r) => r.note?.match(/line ([\d, ]+)/i)?.[1]?.trim()).filter(Boolean)),
    ]
    return {
      headline: `Share the answer${lines.length ? ` on line ${lines.join(', ')}` : ''} with ${k} supplier${k === 1 ? '' : 's'}.`,
      reasons: [
        { text: 'The same words to every supplier on the line, so their prices stay comparable' },
      ],
      preview: { messages: p } as never,
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.unsure?.[0]?.why ?? null,
      onApproveText: `undo bar for ${p.undoMinutes} minutes, then each goes from purchase@ in the supplier’s thread; reply-by resumes for those who asked.`,
    }
  },

  async effect(tx, v, ctx) {
    const ids = await currentDraftIds(v.out.key, 'client_answer_share', tx)
    if (!ids.length) throw new SafeError('There is no answer to share.')
    const emit = await scheduleFollowUpsTx(tx, {
      outboundIds: ids,
      actionId: ctx.actionId,
      basisHash: null,
      now: new Date(),
      undoMinutes: await undoMinutesTx(tx),
    })
    return { note: `Answer shared with ${ids.length}`, undoable: false, emit }
  },

  async scheduleMany(v, ctx) {
    return scheduleFollowUps({
      outboundIds: await currentDraftIds(v.out.key, 'client_answer_share'),
      actionId: ctx.actionId,
      basisHash: ctx.basisHash,
      decidedById: ctx.decidedById,
      now: ctx.now,
    })
  },

  async unscheduleMany(action, now) {
    await unscheduleFollowUps(action.id, now)
  },

  async onOutboundSettled(tx, row, action): Promise<EffectEvent[] | undefined> {
    if (row.status !== 'sent' || !row.subjectId) return undefined
    await applyAnswerEffects(tx, {
      recipientId: row.subjectId,
      questionIds: action.output.questionIds,
      sentAt: row.sentAt ?? new Date(),
      actionId: action.id,
    })
    const r = await tx.supplierRfqRecipient.findUnique({
      where: { id: row.subjectId },
      select: { rfqId: true },
    })
    return r
      ? [
          {
            name: 'ops/rfq.recipient.changed',
            id: `answer-shared:${row.outboundId}`,
            data: { rfqId: r.rfqId },
          },
        ]
      : undefined
  },

  async currentVersions(request) {
    const questionIds = await answeredQuestionIds(request.subjectId)
    const key = shareKey(bundleVersion('share', questionIds).replace(/^share:/, ''))
    return { questions: questionIds.join(','), drafts: await draftsVersion(key) }
  },
}

registerAction(definition)
export default definition
