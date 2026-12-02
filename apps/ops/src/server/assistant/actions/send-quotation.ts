import 'server-only'
import { opsDb } from '@indus/ops-db'
import { enquiryDenyList, scanClientBound } from '../../identity/client-bound'
import {
  onQuotationOutboundSettled,
  scheduleQuotationSend,
  sendInputs,
  undoQuotationSend,
  type SendInputs,
} from '../../quotation/send'
import { registerAction } from '../registry'
import type { ActionDefinition, EffectEvent, ProposalDraft } from '../types'

/**
 * `send_quotation` (#20, S17-T04; boards 106 and 157). Locked Draft and ask: only the Owner approves (UI, approve and
 * the owner_only_approval trigger), click-only, never batched. The cover email is the `quotation_cover` template
 * filled by code; no model writes it. Approval goes through scheduleMany: the INDUS/Q number is allocated in the
 * transaction that approves the quotation, the PDF is issued and attached, and the email leaves from sales@ in the
 * client's thread after the undo window. Undo gives the number back. The approval gate refuses before anything is
 * written while a hard check fails (numbering unseeded, bank block, stamp, credit hold, sales@, identifiers).
 *
 * Request: subject quotation; sourceVersion `send:v<quotation version>`.
 */
export interface SendQuotationOut {
  quotationId: string
  subject: string
  body: string
  to: string[]
  blocked: string | null
}

const definition: ActionDefinition<SendInputs, SendQuotationOut> = {
  key: 'send_quotation',
  group: 'quotes',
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
    const input = await sendInputs(request.subjectId)
    return { input, versions: { quotation: input.version } }
  },

  async propose(input) {
    return {
      ok: true,
      out: {
        quotationId: input.quotationId,
        subject: input.subject,
        body: input.body,
        to: input.to ? [input.to] : [],
        blocked: input.checks.blocks[0]?.text ?? null,
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const fails = input.checks.checks.filter((c) => c.status === 'fail').length
    const warns = input.checks.checks.filter((c) => c.status === 'warn').length
    return {
      out,
      checks: input.checks.checks.map(({ key: _k, ...c }) => c),
      // Computed by code: a hard block is Unsure, warnings Likely, all clear Sure.
      confidence: fails ? 'unsure' : warns ? 'likely' : 'sure',
      ...(fails ? { unsure: input.checks.blocks.map((b) => ({ field: b.key, why: b.text })) } : {}),
    }
  },

  toProposal(v, input): ProposalDraft {
    const shown = input.number ?? input.nextNumber ?? 'INDUS/Q · next free'
    const lines = `${input.linesPriced} line${input.linesPriced === 1 ? '' : 's'}`
    const incl = input.vat !== '0' && !/^0(\.0+)?$/.test(input.vat) ? ' incl. VAT' : ''
    return {
      headline: `Send ${shown} to ${input.clientName} for ${lines}, ${input.currency} ${input.total}${incl}`,
      reasons: [
        { text: 'Priced from the selected supplier quotes on Pricing.' },
        ...(input.deadline ? [{ text: `Client deadline ${input.deadline}.` }] : []),
        ...(input.toFollow.length
          ? [
              {
                text: `Line${input.toFollow.length === 1 ? '' : 's'} ${input.toFollow.join(', ')} still to follow.`,
              },
            ]
          : []),
      ],
      preview: {
        mailbox: input.mailbox?.address ?? null,
        to: v.out.to.length ? v.out.to : ['client contact missing'],
        subject: v.out.subject,
        text: v.out.body || ' ',
        // S18-T07 (boards 106/157): "View online link". On, approval creates the client link and puts its URL in
        // the email; off sends the body without the sentence and creates no link.
        ...(input.bodyOff !== null
          ? {
              toggle: {
                name: 'online_link',
                label: 'View online link',
                defaultOn: input.onlineDefault,
                textOff: input.bodyOff,
              },
            }
          : {}),
      },
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.out.blocked,
      onApproveText:
        'Sends from sales@ in the client’s thread with Krishan’s signature in 5 minutes. No reminder is ever sent about validity.',
    }
  },

  async approvalGate(_v, request, ctx) {
    const u = await opsDb.user.findUnique({
      where: { id: ctx.decidedById },
      select: { role: true },
    })
    if (u?.role !== 'owner') return 'Only the Owner can approve a client quotation.'
    const input = await sendInputs(request.subjectId)
    return input.checks.blocks[0]?.text ?? null
  },

  async approvalCheck(email, request) {
    if (!request.enquiryId) return null
    const deny = await enquiryDenyList(request.enquiryId)
    const s = scanClientBound(`${email.subject}\n${email.body}`, deny)
    const hits = [...s.identity, ...s.money.filter((m) => m.kind === 'margin')]
    return hits.length
      ? `The email names a supplier, a cost or a margin: ${[...new Set(hits.map((h) => `“${h.term}”`))].slice(0, 3).join(', ')}.`
      : null
  },

  // Never called: approval goes through scheduleMany (number, document, then the email).
  async effect() {
    return { note: 'Scheduled by the approval', undoable: false }
  },

  async scheduleMany(v, ctx) {
    return scheduleQuotationSend({
      actionId: ctx.actionId,
      version: ctx.version,
      basisHash: ctx.basisHash,
      decidedById: ctx.decidedById,
      now: ctx.now,
      quotationId: v.out.quotationId,
    })
  },

  async unscheduleMany(action, now) {
    await undoQuotationSend(action.id, null, now)
  },

  async onOutboundSettled(tx, row, action): Promise<EffectEvent[] | undefined> {
    return onQuotationOutboundSettled(tx, row, action.id)
  },

  async currentVersions(request) {
    const q = await opsDb.quotation.findUnique({
      where: { id: request.subjectId },
      select: { version: true },
    })
    return { quotation: q?.version ?? -1 }
  },
}

registerAction(definition)
export default definition
