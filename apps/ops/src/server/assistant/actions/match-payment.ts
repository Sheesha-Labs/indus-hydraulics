import 'server-only'
import { opsDb } from '@indus/ops-db'
import { ADVANCE_RECEIVED, allocateAdvance } from '../../orders/advance'
import { getSettings } from '../../settings/get'
import { registerAction } from '../registry'
import type { ActionDefinition, ProposalDraft } from '../types'

/**
 * `match_payment` (S24-T03, board 40; Suggest, never above it). A client payment from Zoho that names no proforma, or
 * names more than one: the card offers each open advance proforma of that client and currency, or "Hold as
 * unallocated". The person's choice allocates it (and, at or above the release percentage, releases the held
 * supplier POs). Never records a payment on its own. Request: subject = the payment; sourceVersion `payment:<id>`.
 */
export interface MatchInput {
  paymentId: string
  amount: string
  currency: string
  reference: string | null
  client: string | null
  releasePct: number
  candidates: Array<{ invoiceId: string; number: string; clientPo: string; outstanding: string }>
}
export interface MatchOut {
  paymentId: string
  amount: number
  releasePct: number
}

const definition: ActionDefinition<MatchInput, MatchOut> = {
  key: 'match_payment',
  group: 'money',
  aiPurpose: 'classify',
  external: false,
  concurrencyGroup: 'money',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const p = await opsDb.paymentReceived.findUniqueOrThrow({
      where: { id: request.subjectId },
      select: {
        id: true,
        amount: true,
        currency: true,
        reference: true,
        clientId: true,
        status: true,
      },
    })
    const [[orders], open, client] = await Promise.all([
      getSettings(['orders'] as const),
      opsDb.clientInvoice.findMany({
        where: {
          kind: 'proforma_advance',
          status: { in: ['sent', 'part_paid', 'overdue'] },
          currency: p.currency,
          ...(p.clientId ? { clientId: p.clientId } : {}),
        },
        take: 20,
        select: {
          id: true,
          number: true,
          amountDue: true,
          amountPaid: true,
          order: { select: { clientPoNumber: true } },
        },
      }),
      p.clientId
        ? opsDb.company.findUnique({ where: { id: p.clientId }, select: { name: true } })
        : null,
    ])
    return {
      input: {
        paymentId: p.id,
        amount: p.amount.toDecimalPlaces(2).toString(),
        currency: p.currency,
        reference: p.reference,
        client: client?.name ?? null,
        releasePct: orders.advanceReleasePct,
        candidates: open.map((o) => ({
          invoiceId: o.id,
          number: o.number ?? 'Proforma',
          clientPo: o.order.clientPoNumber,
          outstanding: (Number(o.amountDue) - Number(o.amountPaid)).toFixed(2),
        })),
      },
      versions: { status: p.status, candidates: open.length },
    }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    return {
      ok: true,
      out: {
        paymentId: input.paymentId,
        amount: Number(input.amount),
        releasePct: input.releasePct,
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out) {
    return {
      out,
      checks: [],
      confidence: 'unsure',
      unsure: [{ field: 'proforma', why: 'Which proforma this payment is for' }],
    }
  },

  toProposal(_v, input): ProposalDraft {
    return {
      headline: `Payment ${input.currency} ${input.amount}${input.client ? ` from ${input.client}` : ''}${input.reference ? `, ref “${input.reference}”` : ''}: which advance is it for?`,
      reasons: [
        {
          text: 'It names no proforma, or names more than one. Zoho Books has the payment; Operations only allocates it.',
        },
      ],
      preview: null,
      checks: [],
      confidence: 'unsure',
      options: [
        ...input.candidates.map((c) => ({
          key: c.invoiceId,
          label: `${c.number} · ${c.clientPo}`,
          consequence: `${input.currency} ${c.outstanding} outstanding`,
        })),
        { key: 'hold', label: 'Hold as unallocated', consequence: 'Leave it for the accountant' },
      ],
      onApproveText:
        'Allocates the payment to the proforma you chose; at the release percentage the held supplier POs go.',
    }
  },

  async effect(tx, verified, ctx) {
    const choice = ctx.chosenOption
    if (!choice || choice === 'hold') return { note: 'Held as unallocated' }
    const out = await allocateAdvance(tx, {
      paymentId: verified.out.paymentId,
      invoiceId: choice,
      amount: verified.out.amount,
      releasePct: verified.out.releasePct,
      actor: ctx.decidedById ? { kind: 'user', id: ctx.decidedById } : { kind: 'assistant' },
      actionId: ctx.actionId,
    })
    return {
      note: out.released ? 'Allocated · advance received' : `Allocated · ${out.pct}% received`,
      ...(out.released
        ? {
            emit: [
              {
                name: ADVANCE_RECEIVED,
                id: `advance-received:${out.orderId}`,
                data: { orderId: out.orderId },
              },
            ],
          }
        : {}),
    }
  },
}

registerAction(definition)
export default definition
