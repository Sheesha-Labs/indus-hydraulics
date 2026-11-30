import 'server-only'
import { longDate, type RfqMessagesPreview } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../../lib/safe-message'
import {
  currentDraftIds,
  scheduleFollowUps,
  scheduleFollowUpsTx,
  undoMinutesTx,
  unscheduleFollowUps,
} from '../../sourcing/followups'
import {
  changeKey,
  rfqChangePreview,
  setChangeStatus,
  settleChangeStatus,
} from '../../sourcing/rfq-change'
import { registerAction } from '../registry'
import type { ActionDefinition, ActionRequest, Check, ProposalDraft } from '../types'

/**
 * `rfq_change_followup` (S14-T03, board 139; seeded Draft and ask, Do and tell under Hands-off). One card per
 * rfq_change: an RFQ update to the suppliers the change affects only, each in their own thread from purchase@ with
 * sales@ in Cc; a supplier on leave gets it on their first working day back. The drafts were written and
 * identifier-checked before the card. Never a new thread when one exists; never resent automatically.
 */
export interface ChangeInput {
  changeId: string
  rfqId: string
  key: string
  preview: RfqMessagesPreview
}

const changeIdOf = (r: ActionRequest) => String(r.sourceVersion).replace(/^change:/, '')

async function draftsVersion(key: string): Promise<string> {
  const rows = await opsDb.outboundEmail.findMany({
    where: {
      kind: 'supplier_rfq_change',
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

const definition: ActionDefinition<ChangeInput, ChangeInput> = {
  key: 'rfq_change_followup',
  group: 'sourcing',
  aiPurpose: 'other',
  external: true,
  concurrencyGroup: 'sourcing',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const changeId = changeIdOf(request)
    const key = changeKey(changeId)
    const preview = await rfqChangePreview(changeId)
    return {
      input: { changeId, rfqId: request.subjectId, key, preview },
      versions: { change: changeId, drafts: await draftsVersion(key) },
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
    const later = p.rows.filter((r) => r.deferredUntil)
    const failing = p.rows.filter((r) => !r.passed)
    const checks: Check[] = [
      failing.length
        ? {
            label: 'Identifier check clear on all',
            status: 'fail',
            detail: `Not passed for ${failing.map((r) => r.supplier).join(', ')}`,
          }
        : { label: `Identifier check clear on all ${p.rows.length}`, status: 'pass' },
      { label: 'Only the suppliers the change affects, in their own threads', status: 'pass' },
      p.untouched.length
        ? {
            label: `${p.untouched.length} other RFQ${p.untouched.length === 1 ? '' : 's'} untouched: no message`,
            status: 'pass',
          }
        : { label: 'No other RFQ on this enquiry', status: 'pass' },
    ]
    if (later.length)
      checks.push({
        label: `${later.length} out of office: sent when back`,
        status: 'warn',
        detail: later
          .map((r) => longDate(r.deferredUntil!).replace(/ (\w{3})\w*$/, ' $1'))
          .join(', '),
      })
    return {
      out,
      checks,
      confidence: failing.length || !p.rows.length ? 'unsure' : 'sure',
      ...(failing.length
        ? { unsure: [{ field: 'identifier', why: 'An identifier check has not passed' }] }
        : {}),
    }
  },

  toProposal(v): ProposalDraft {
    const p = v.out.preview
    const k = p.rows.filter((r) => !r.deferredUntil).length
    const later = p.rows.length - k
    return {
      headline: `Send an RFQ update on ${p.rfqRef} to ${p.rows.length} supplier${p.rows.length === 1 ? '' : 's'}.`,
      reasons: [
        ...(p.cause
          ? [
              {
                text: `${p.cause.label}${p.cause.quote ? `: “${p.cause.quote}”` : ''}`.slice(
                  0,
                  600
                ),
              },
            ]
          : []),
        ...p.effect.map((text) => ({ text })),
      ],
      preview: { messages: p } as never,
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.unsure?.[0]?.why ?? null,
      onApproveText: `undo bar for ${p.undoMinutes} minutes, then ${k} send${k === 1 ? 's' : ''} in each supplier’s morning${later ? `; ${later} when back from leave` : ''}.`,
    }
  },

  async onProposed(tx, v, ctx) {
    await setChangeStatus(tx, v.out.changeId, 'proposed', ctx.actionId)
    return { note: `${v.out.preview.rfqRef} update waiting for approval` }
  },

  async effect(tx, v, ctx) {
    const ids = await currentDraftIds(v.out.key, 'supplier_rfq_change', tx)
    if (!ids.length) throw new SafeError(`${v.out.preview.rfqRef} has no update to send.`)
    const emit = await scheduleFollowUpsTx(tx, {
      outboundIds: ids,
      actionId: ctx.actionId,
      basisHash: null,
      now: new Date(),
      undoMinutes: await undoMinutesTx(tx),
    })
    await setChangeStatus(tx, v.out.changeId, 'proposed', ctx.actionId, ids)
    return { note: `RFQ update scheduled for ${ids.length}`, undoable: false, emit }
  },

  async scheduleMany(v, ctx) {
    const ids = await currentDraftIds(v.out.key, 'supplier_rfq_change')
    return scheduleFollowUps({
      outboundIds: ids,
      actionId: ctx.actionId,
      basisHash: ctx.basisHash,
      decidedById: ctx.decidedById,
      now: ctx.now,
      onScheduled: (tx: Prisma.TransactionClient) =>
        setChangeStatus(tx, v.out.changeId, 'proposed', ctx.actionId, ids),
    })
  },

  async unscheduleMany(action, now) {
    await unscheduleFollowUps(action.id, now)
  },

  async onOutboundSettled(tx, _row, action) {
    await settleChangeStatus(tx, action.output.changeId)
    return undefined
  },

  async currentVersions(request) {
    const changeId = changeIdOf(request)
    return { change: changeId, drafts: await draftsVersion(changeKey(changeId)) }
  },
}

registerAction(definition)
export default definition
