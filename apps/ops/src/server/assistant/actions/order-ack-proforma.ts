import 'server-only'
import { opsDb } from '@indus/ops-db'
import { enquiryDenyList, scanClientBound } from '../../identity/client-bound'
import {
  ackInputs,
  onOrderAckSettled,
  scheduleOrderAck,
  undoOrderAck,
  type AckInputs,
} from '../../orders/ack'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, EffectEvent, ProposalDraft } from '../types'

/**
 * `order_ack_proforma` (#26, S24-T02, board 38; max Draft and ask, client prices: only the Owner approves). The OA
 * and, with an advance, the PI go from sales@ in the client's thread with a cover from the `order_ack_cover`
 * template. Approval goes through scheduleMany (numbers, documents, the Ops-only proforma, then the email); Undo
 * gives both numbers back. Request: subject order; sourceVersion `ack:v<order version>`.
 */
export interface AckOut {
  orderId: string
  subject: string
  body: string
  to: string[]
  blocked: string | null
}

const definition: ActionDefinition<AckInputs, AckOut> = {
  key: 'order_ack_proforma',
  group: 'orders',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',
  batchable: false,
  ownerOnly: true,
  alwaysAsk: {
    guardrail: 'fixed_client_prices',
    reason: 'Client prices are never sent without your approval',
  },

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await ackInputs(request.subjectId)
    return { input, versions: { stage: input.stage, blocks: input.blocks.length } }
  },

  async currentVersions(request) {
    const i = await ackInputs(request.subjectId)
    return { stage: i.stage, blocks: i.blocks.length }
  },

  async propose(input) {
    return {
      ok: true,
      out: {
        orderId: input.orderId,
        subject: input.subject,
        body: input.body,
        to: input.to ? [input.to] : [],
        blocked: input.blocks[0] ?? null,
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const checks: Check[] = [
      input.blocks.length
        ? { label: 'Ready to send', status: 'fail', detail: input.blocks.join(' ') }
        : { label: 'Ready to send', status: 'pass' },
      input.missing.length
        ? {
            label: 'Wording from the template',
            status: 'fail',
            detail: `Missing: ${input.missing.join(', ')}`,
          }
        : { label: 'Wording from the template', status: 'pass' },
      {
        label: 'No supplier names, costs or margins',
        status: input.blocks.some((b) => b.includes('names a supplier')) ? 'fail' : 'pass',
      },
    ]
    const fails = checks.filter((c) => c.status === 'fail').length
    return {
      out,
      checks,
      confidence: fails ? 'unsure' : 'sure',
      ...(fails
        ? { unsure: [{ field: 'send', why: input.blocks[0] ?? 'The wording is incomplete' }] }
        : {}),
    }
  },

  toProposal(v, input): ProposalDraft {
    const docs = `${input.oaNext ?? 'INDUS/OA · next free'}${input.advancePct > 0 ? ` and ${input.piNext ?? 'INDUS/PI · next free'}` : ''}`
    return {
      headline: `Acknowledge ${input.clientPo} (${input.orderRef}): ${docs}`,
      reasons: [
        { text: `The client PO passed the PO check and ${input.orderRef} was created.` },
        ...(input.advance
          ? [
              {
                text: `Advance ${input.advancePct}% · ${input.currency} ${input.advance}, due on receipt.`,
              },
            ]
          : [{ text: 'No advance: the order goes straight to production.' }]),
      ],
      preview: {
        mailbox: input.mailbox?.address ?? null,
        to: v.out.to.length ? v.out.to : ['client contact missing'],
        subject: v.out.subject,
        text: v.out.body || ' ',
      },
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.out.blocked,
      onApproveText:
        input.advancePct > 0
          ? 'OA and PI from sales@ in the client’s thread; the order moves to Advance and reminders start. Supplier POs stay on hold until the advance is in. Undo 5 minutes.'
          : 'OA from sales@ in the client’s thread; the order moves to Production. Undo 5 minutes.',
    }
  },

  async approvalGate(_v, request, ctx) {
    const u = await opsDb.user.findUnique({
      where: { id: ctx.decidedById },
      select: { role: true },
    })
    if (u?.role !== 'owner') return 'Only the Owner sends client prices.'
    const i = await ackInputs(request.subjectId)
    return i.blocks[0] ?? null
  },

  async approvalCheck(email, request) {
    if (!request.enquiryId) return null
    const deny = await enquiryDenyList(request.enquiryId)
    const s = scanClientBound(`${email.subject}\n${email.body}`, deny)
    const hits = [...s.identity, ...s.money.filter((m) => m.kind === 'margin')]
    return hits.length
      ? `The email names a supplier, a cost or a margin: “${hits[0]!.term}”.`
      : null
  },

  // Never called: approval goes through scheduleMany (numbers, documents, then the email).
  async effect() {
    return { note: 'Scheduled by the approval', undoable: false }
  },

  async scheduleMany(v, ctx) {
    return scheduleOrderAck({ ...ctx, orderId: v.out.orderId })
  },

  async unscheduleMany(action, now) {
    await undoOrderAck(action.id, now)
  },

  async onOutboundSettled(tx, row, action): Promise<EffectEvent[] | undefined> {
    return onOrderAckSettled(tx, row, action.id)
  },
}

registerAction(definition)
export default definition
