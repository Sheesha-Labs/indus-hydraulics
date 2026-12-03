import 'server-only'
import {
  clientPoSchema,
  detectRepeatOrder,
  matchPoToQuotation,
  verifyClientPo,
  type PoMatch,
  type VerifiedPo,
} from '@indus/ops-core'
import type { Prisma } from '@indus/ops-db'
import { createPoCheck } from '../../orders/po-check/create'
import { gatherPoMail, type PoMailInput } from '../../orders/po-check/gather'
import { clientPoUser, PROMPT_VERSION, SYSTEM_PARTS } from '../prompts/client-po-capture.v1'
import { actionRequestEvent } from '../request'
import type { ActionDefinition, Check, EffectEvent, ProposalDraft } from '../types'

/**
 * #24 recognise client PO, the mail half (S22-T03; board 69 states). A message classified client_po is read
 * (client-po-capture@1, Sonnet; every value kept only with its quote), matched to the quotation it answers (code:
 * the INDUS/Q it cites, else its thread, the client's ref, an ENQ ref) and, once a person confirms the card, the PO
 * check opens: po_check, the PO filed as a client_po document, the email linked to the enquiry, Indus/PO from the
 * label rules, and #25's receipt draft requested. A PO is never a new enquiry and allocates no ENQ number.
 *
 *   matched            → po_check (flagged references_superseded when it cites an older revision)
 *   no quotation       → Unsure: "PO with no quotation: quote first" (a person creates or links the enquiry)
 *   repeat order       → flagged on the card with the earlier PO number (the repeat enquiry is a person's step)
 *   not a PO           → Unsure: nothing written
 * Backfilled and imported mail never reaches here (the router acts on live mail only); the gather says so too.
 */
export interface PoMailOut {
  po: VerifiedPo
  match: PoMatch
  repeatOf: string | null
  skipped: 'origin' | null
}

const NO_PO: VerifiedPo = {
  isPurchaseOrder: false,
  poNumber: null,
  poDate: null,
  currency: null,
  quotationRefs: [],
  lines: [],
  terms: {
    payment: null,
    deliveryDate: null,
    incoterm: null,
    latePenalty: null,
    documents: null,
    inspection: null,
    warranty: null,
  },
  authoriser: null,
  dropped: [],
}

const numberOf = (input: PoMailInput, id: string) =>
  input.candidates.find((c) => c.id === id)?.number ?? 'the quotation'

export const mailHalf: ActionDefinition<PoMailInput, PoMailOut> = {
  key: 'recognise_client_po',
  group: 'orders',
  aiPurpose: 'extract',
  external: false,
  concurrencyGroup: 'orders',
  surface: 'review',

  estimate: (i) => ({
    chars: i.documents.reduce((n, d) => n + d.text.length, 0) + 2_000,
    maxTokens: 4_000,
  }),

  async gather({ request }) {
    const input = await gatherPoMail(request.subjectId)
    return { input, versions: { message: input.messageId, documents: input.documents.length } }
  },

  async currentVersions(request) {
    return {
      message: request.subjectId,
      documents: (await gatherPoMail(request.subjectId)).documents.length,
    }
  },

  async propose(input, ai) {
    const free = { costUsd: '0.000000', model: null, promptVersion: null, callIds: [] as string[] }
    if (input.origin !== 'live')
      return {
        ok: true,
        out: {
          po: NO_PO,
          match: { kind: 'none', reason: 'Imported mail' },
          repeatOf: null,
          skipped: 'origin',
        },
        ...free,
      }
    const res = await ai.call({
      route: 'capture',
      system: SYSTEM_PARTS,
      user: clientPoUser({ subject: input.subject, from: input.from, documents: input.documents }),
      zod: clientPoSchema,
      maxTokens: 4_000,
      promptVersion: PROMPT_VERSION,
    })
    if (!res.ok)
      return {
        ok: false,
        reason: res.reason,
        detail: res.detail,
        costUsd: res.costUsd,
        callIds: res.callIds,
      }
    const all = input.documents.map((d) => d.text).join('\n')
    const po = verifyClientPo(res.value, all)
    const text = `${input.subject}\n${all}`
    return {
      ok: true,
      out: {
        po,
        match: po.isPurchaseOrder
          ? matchPoToQuotation({
              text,
              threadEnquiryId: input.threadEnquiryId,
              senderClientId: input.senderClientId,
              candidates: input.candidates,
            })
          : { kind: 'none', reason: 'Not a purchase order' },
        repeatOf: po.isPurchaseOrder ? detectRepeatOrder(text) : null,
        skipped: null,
      },
      costUsd: res.costUsd,
      model: res.model,
      promptVersion: PROMPT_VERSION,
      callIds: res.callIds,
    }
  },

  async verify(out, input) {
    const m = out.match
    const checks: Check[] = [
      out.po.isPurchaseOrder
        ? {
            label: 'A purchase order',
            status: 'pass',
            ...(out.po.poNumber ? { detail: out.po.poNumber } : {}),
          }
        : {
            label: 'A purchase order',
            status: 'fail',
            detail: out.skipped
              ? 'Imported mail is never acted on'
              : 'It does not read as an order',
          },
      m.kind === 'matched'
        ? {
            label: `Matched to ${numberOf(input, m.quotationId)}`,
            status: 'pass',
            detail: m.reason,
          }
        : m.kind === 'unsure'
          ? { label: 'Which quotation', status: 'warn', detail: m.reason }
          : {
              label: 'Which quotation',
              status: out.po.isPurchaseOrder ? 'fail' : 'pass',
              detail: m.reason,
            },
      ...(m.kind === 'matched' && m.flags.includes('references_superseded')
        ? [
            {
              label: `It cites ${m.cited}, which was replaced`,
              status: 'warn' as const,
              detail: 'Checked against the latest revision',
            },
          ]
        : []),
      ...(out.repeatOf ? [{ label: `Repeat of PO ${out.repeatOf}`, status: 'warn' as const }] : []),
      ...(out.po.dropped.length
        ? [
            {
              label: 'Values without their words in the PO were left out',
              status: 'warn' as const,
              detail: out.po.dropped.join(', '),
            },
          ]
        : []),
      {
        label: `${out.po.lines.length} line${out.po.lines.length === 1 ? '' : 's'} read`,
        status: out.po.lines.length ? 'pass' : 'warn',
      },
    ]
    const ok = out.po.isPurchaseOrder && m.kind === 'matched'
    return {
      out,
      checks,
      confidence: ok
        ? m.kind === 'matched' && m.confidence === 'sure'
          ? 'sure'
          : 'likely'
        : 'unsure',
      ...(ok
        ? {}
        : {
            unsure: [
              {
                field: 'quotation',
                why: !out.po.isPurchaseOrder
                  ? 'It does not read as a purchase order'
                  : m.kind === 'unsure'
                    ? m.reason
                    : 'PO with no quotation: quote first, or link it to an enquiry from Mail',
              },
            ],
          }),
    }
  },

  toProposal(v, input): ProposalDraft {
    const m = v.out.match
    const po = v.out.po.poNumber ?? 'A PO'
    return {
      headline:
        m.kind === 'matched'
          ? `matched ${po} to ${numberOf(input, m.quotationId)}; the PO check opens when you confirm`
          : v.out.po.isPurchaseOrder
            ? `${po} from ${input.from}: no quotation found, quote first`
            : `Not a purchase order: ${input.subject}`,
      reasons: [
        ...(m.kind !== 'none' || v.out.po.isPurchaseOrder ? [{ text: `${m.reason}.` }] : []),
        ...(v.out.po.lines.length
          ? [{ text: `${v.out.po.lines.length} lines and the terms were read from the PO.` }]
          : []),
      ],
      checks: v.checks,
      confidence: v.confidence,
      onApproveText:
        m.kind === 'matched'
          ? 'Opens the PO check on the quotation, files the PO and drafts the receipt from sales@.'
          : null,
    }
  },

  async effect(tx: Prisma.TransactionClient, v, ctx) {
    const m = v.out.match
    if (!v.out.po.isPurchaseOrder || m.kind !== 'matched') return { note: 'Nothing opened' }
    const q = await tx.quotation.findUniqueOrThrow({
      where: { id: m.quotationId },
      select: { clientId: true },
    })
    const file = await tx.mailAttachment.findFirst({
      where: { messageId: ctx.request.subjectId, fileId: { not: null } },
      orderBy: { id: 'asc' },
      select: { fileId: true },
    })
    const check = await createPoCheck(tx, {
      enquiryId: m.enquiryId,
      quotationId: m.quotationId,
      messageId: ctx.request.subjectId,
      po: v.out.po,
      flags: [...m.flags, ...(v.out.repeatOf ? ['repeat_order'] : [])],
      file: file?.fileId ? { fileId: file.fileId } : null,
      actionId: ctx.actionId,
      companyId: q.clientId,
    })
    const emit: EffectEvent[] = []
    if (check.created) {
      const ack = actionRequestEvent({
        actionKey: 'ack_po_receipt',
        subjectType: 'mail_message',
        subjectId: ctx.request.subjectId,
        enquiryId: m.enquiryId,
        trigger: 'po.recognised',
        origin: 'live',
        sourceVersion: check.id,
      })
      emit.push({ name: ack.name, id: ack.id, data: JSON.parse(JSON.stringify(ack.data)) })
      emit.push({
        name: 'ops/po.received',
        id: `po-received:${check.id}`,
        data: { poCheckId: check.id, enquiryId: m.enquiryId },
      })
    }
    return { note: `matched ${v.out.po.poNumber ?? 'the PO'}; PO check open`, emit }
  },
}
