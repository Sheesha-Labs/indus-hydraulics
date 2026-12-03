import 'server-only'
import { opsDb } from '@indus/ops-db'
import { checkSupplierBound } from '../../identity/supplier-bound'
import { changeSupplierPoStatus } from '../../orders/supplier-pos'
import {
  onPoSettled,
  poInputs,
  schedulePoSend,
  undoPoSend,
  type PoInputs,
} from '../../orders/supplier-po-flow'
import { registerAction } from '../registry'
import type { ActionDefinition, EffectEvent, ProposalDraft } from '../types'

/**
 * `supplier_pos` (#28, S24-T04, board 70; locked Draft and ask — the Assistant never raises or approves a PO). One
 * card per draft PO: the PO from purchase@ in the supplier's RFQ thread with the `supplier_po_cover` template, the
 * identifier check on the email and every printed field, and whether it is held until the client's advance. Only
 * the Owner approves (here, in the approval gate and by the database trigger on approvedById). Request: subject
 * supplier_po; sourceVersion `po:v<n>`.
 */
export interface PoOut {
  poId: string
  subject: string
  body: string
  to: string[]
  blocked: string | null
}

const definition: ActionDefinition<PoInputs, PoOut> = {
  key: 'supplier_pos',
  group: 'orders',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',
  batchable: false,
  ownerOnly: true,
  alwaysAsk: {
    guardrail: 'supplier_po_person',
    reason: 'A supplier PO is always approved by the Owner',
  },

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await poInputs(request.subjectId)
    return { input, versions: { status: input.status, blocks: input.blocks.length } }
  },

  async currentVersions(request) {
    const i = await poInputs(request.subjectId)
    return { status: i.status, blocks: i.blocks.length }
  },

  async propose(input) {
    return {
      ok: true,
      out: {
        poId: input.poId,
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
    const fails =
      input.checks.filter((c) => c.status === 'fail').length + (input.blocks.length ? 1 : 0)
    return {
      out,
      checks: input.blocks.length
        ? [
            ...input.checks,
            { label: 'Ready to approve', status: 'fail' as const, detail: input.blocks.join(' ') },
          ]
        : input.checks,
      confidence: fails
        ? 'unsure'
        : input.checks.some((c) => c.status === 'warn')
          ? 'likely'
          : 'sure',
      ...(fails ? { unsure: [{ field: 'po', why: input.blocks[0] ?? 'A check failed' }] } : {}),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: `${input.held ? 'Approve and hold' : 'Send'} ${input.next ?? 'the PO'} to ${input.supplierName}: ${input.lines} line${input.lines === 1 ? '' : 's'}, ${input.currency} ${input.total}`,
      reasons: [
        {
          text: `For ${input.orderRef}, at the prices of their offer${input.supplierRef ? ` ${input.supplierRef}` : ''}.`,
        },
        ...(input.held
          ? [
              {
                text: 'Held until the client’s advance is received; it leaves on its own when the advance is matched.',
              },
            ]
          : []),
      ],
      preview: {
        mailbox: input.mailbox?.address ?? null,
        to: v.out.to.length ? v.out.to : ['supplier contact missing'],
        subject: v.out.subject,
        text: v.out.body || ' ',
      },
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.out.blocked,
      onApproveText: input.held
        ? 'Numbers and stores the PO; it is held and leaves from purchase@ in the RFQ thread when the client’s advance is in.'
        : 'Sends from purchase@ in the RFQ thread in 5 minutes. The acknowledgement is chased if it does not come.',
    }
  },

  async onProposed(tx, verified, ctx) {
    const po = await tx.supplierPo.findUniqueOrThrow({
      where: { id: verified.out.poId },
      select: { status: true },
    })
    if (po.status === 'draft')
      await changeSupplierPoStatus(tx, {
        poId: verified.out.poId,
        to: 'awaiting_approval',
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
      })
    return { note: 'Waiting for the Owner' }
  },

  async approvalGate(_v, request, ctx) {
    const u = await opsDb.user.findUnique({
      where: { id: ctx.decidedById },
      select: { role: true },
    })
    if (u?.role !== 'owner') return 'Only Krishan can approve supplier POs.'
    const i = await poInputs(request.subjectId)
    return i.blocks[0] ?? null
  },

  async approvalCheck(email, request) {
    const i = await poInputs(request.subjectId)
    const c = await checkSupplierBound(`${email.subject}\n${email.body}`, {
      exempt: [i.supplierName.toLowerCase()],
    })
    return c.passed ? null : `The email names a client (${c.hits.map((h) => h.term).join(', ')}).`
  },

  // Never called: approval goes through scheduleMany (number, document, then the email).
  async effect() {
    return { note: 'Scheduled by the approval', undoable: false }
  },

  async scheduleMany(v, ctx) {
    return schedulePoSend({ ...ctx, poId: v.out.poId })
  },

  async unscheduleMany(action, now) {
    await undoPoSend(action.id, now)
  },

  async onOutboundSettled(tx, row, action): Promise<EffectEvent[] | undefined> {
    // The acknowledgement date is set by the supplier-ack clock (it reads the supplier's calendar outside this
    // transaction).
    await onPoSettled(tx, row, action.id, null)
    return []
  },
}

registerAction(definition)
export default definition
