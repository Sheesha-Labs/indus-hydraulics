import 'server-only'
import { fillTemplate, replyReferences, type ScanHit } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { checkSupplierBound } from '../../identity/supplier-bound'
import { escalateIfUnanswered } from '../../orders/production'
import { getSettings } from '../../settings/get'
import { writeTracked } from '../write-tracked'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * #29 production chasing (`production_chasing`, S25-T01, board 41; Draft and ask under Careful, Do and tell under
 * Balanced). From purchase@ in the PO's thread: the weekly status ask (`status:<iso week>`, template
 * production_status_ask) or a chase (`chase:<ts>`, template production_chase). The identifier check keeps every
 * client's identity out. Sending records chase_sent; after N unanswered chases the Owner gets one call task.
 */
export interface ChaseInput {
  poId: string
  mode: 'status' | 'chase'
  number: string | null
  supplierName: string
  status: string
  thread: {
    mailboxId: string
    mailbox: string
    threadId: string | null
    to: string[]
    subject: string
    inReplyTo: string | null
  } | null
  contact: { id: string | null; firstName: string | null }
  template: { subject: string; body: string } | null
  photos: boolean
  enquiryId: string
  ownerName: string | null
  threshold: number
}
export interface ChaseOut {
  poId: string
  subject: string
  body: string
  missing: string[]
  hits: ScanHit[]
  threshold: number
}

async function gather(poId: string, version: string): Promise<ChaseInput> {
  const mode = version.startsWith('chase') ? 'chase' : 'status'
  const po = await opsDb.supplierPo.findUniqueOrThrow({
    where: { id: poId },
    select: {
      id: true,
      number: true,
      status: true,
      inspectionRequired: true,
      sentOutboundId: true,
      supplier: { select: { name: true } },
      contact: { select: { id: true, email: true, name: true } },
      order: { select: { enquiryId: true } },
    },
  })
  const helper = await opsDb.user.findFirst({
    where: { status: 'active', role: 'helper' },
    orderBy: { createdAt: 'asc' },
    select: { name: true },
  })
  const [sent, mailbox, tpl, [production]] = await Promise.all([
    po.sentOutboundId
      ? opsDb.outboundEmail.findUnique({
          where: { id: po.sentOutboundId },
          select: { threadId: true, subject: true, rfcMessageId: true },
        })
      : null,
    opsDb.mailbox.findFirst({
      where: { role: 'supplier', status: { in: ['live', 'behind'] } },
      select: { id: true, address: true },
    }),
    opsDb.emailTemplate.findUnique({
      where: { key: mode === 'chase' ? 'production_chase' : 'production_status_ask' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    getSettings(['production'] as const),
  ])
  return {
    poId: po.id,
    mode,
    number: po.number,
    supplierName: po.supplier.name,
    status: po.status,
    thread:
      mailbox && po.contact?.email
        ? {
            mailboxId: mailbox.id,
            mailbox: mailbox.address,
            threadId: sent?.threadId ?? null,
            to: [po.contact.email],
            subject: sent?.subject ?? `Purchase order ${po.number ?? ''}`.trim(),
            inReplyTo: sent?.rfcMessageId ?? null,
          }
        : null,
    contact: { id: po.contact?.id ?? null, firstName: po.contact?.name?.split(/\s+/)[0] ?? null },
    template: tpl ? { subject: tpl.subjectTemplate, body: tpl.bodyTemplate } : null,
    photos: po.inspectionRequired,
    enquiryId: po.order.enquiryId,
    ownerName: helper?.name ?? 'Purchasing',
    threshold: production.unansweredChasesBeforeCall,
  }
}

const definition: ActionDefinition<ChaseInput, ChaseOut> = {
  key: 'production_chasing',
  group: 'orders',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',
  batchable: true,

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gather(request.subjectId, String(request.sourceVersion))
    return { input, versions: { status: input.status } }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    const values = {
      contact_first_name: input.contact.firstName ?? 'Sir or Madam',
      original_subject: input.thread?.subject ?? 'Purchase order',
      po_number: input.number ?? 'our purchase order',
      photos_clause: input.photos ? ', with photos of the goods before packing' : '',
      owner_name: input.ownerName ?? 'Purchasing',
    }
    const subject = input.template
      ? fillTemplate(input.template.subject, values)
      : { text: values.original_subject, missing: [] as string[] }
    const body = input.template
      ? fillTemplate(input.template.body, values)
      : { text: '', missing: ['template'] }
    const text = body.text.replace(/\n{3,}/g, '\n\n').trim()
    const check = await checkSupplierBound(`${subject.text}\n${text}`, {
      exempt: [input.supplierName.toLowerCase()],
    })
    return {
      ok: true,
      out: {
        poId: input.poId,
        subject: `Re: ${subject.text.replace(/^(\s*re:\s*)+/i, '')}`,
        body: text,
        missing: [
          ...new Set([...subject.missing, ...body.missing].filter((m) => m !== 'photos_clause')),
        ],
        hits: check.hits,
        threshold: input.threshold,
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const checks: Check[] = [
      out.hits.length
        ? {
            label: 'No client name, reference or part number',
            status: 'fail',
            detail: out.hits.map((h) => h.term).join(', '),
          }
        : { label: 'No client name, reference or part number', status: 'pass' },
      input.thread
        ? {
            label: 'In the PO thread, from purchase@',
            status: 'pass',
            detail: input.thread.mailbox,
          }
        : {
            label: 'In the PO thread, from purchase@',
            status: 'fail',
            detail: 'No supplier contact or purchase mailbox',
          },
    ]
    const ok = !out.hits.length && !!input.thread && !out.missing.length
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok ? {} : { unsure: [{ field: 'email', why: 'The email cannot go as drafted' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline:
        input.mode === 'chase'
          ? `Chase ${input.supplierName} for the status of ${input.number ?? 'the PO'}`
          : `Ask ${input.supplierName} for this week’s status of ${input.number ?? 'the PO'}`,
      reasons: [
        {
          text:
            input.mode === 'chase'
              ? 'No answer to the last status request.'
              : 'No news in the last 7 days.',
        },
      ],
      preview: input.thread
        ? {
            mailbox: input.thread.mailbox,
            to: input.thread.to,
            subject: v.out.subject,
            text: v.out.body,
          }
        : null,
      checks: v.checks,
      confidence: v.confidence,
      onApproveText: `Sends from ${input.thread?.mailbox ?? 'purchase@'} in the PO thread in the supplier’s morning.`,
    }
  },

  async effect(tx, verified, ctx) {
    const o = verified.out
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
        subjectType: 'supplier_po',
        subjectId: o.poId,
        changes: [{ field: 'chase', before: null, after: 'chase_sent', kind: 'other' }],
        note: 'Status request sent',
      },
      async (t) => {
        await t.supplierChaseEvent.create({
          data: {
            supplierPoId: o.poId,
            at: new Date(),
            kind: 'chase_sent',
            actionId: ctx.actionId,
          },
        })
        await escalateIfUnanswered(t, o.poId, o.threshold)
      }
    )
    return { note: 'Status request scheduled', undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    if (!input.thread || v.out.missing.length || v.out.hits.length) return null
    return {
      kind: 'supplier_production_chase',
      mailboxId: input.thread.mailboxId,
      to: input.thread.to,
      subject: v.out.subject,
      bodyHtml: v.out.body
        .split(/\n{2,}/)
        .map(
          (p) =>
            `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`
        )
        .join(''),
      bodyText: v.out.body,
      threadId: input.thread.threadId,
      ...(input.thread.inReplyTo
        ? {
            inReplyToRfcId: input.thread.inReplyTo,
            referencesRfcIds: replyReferences([], input.thread.inReplyTo),
          }
        : {}),
      enquiryId: input.enquiryId,
      contactId: input.contact.id,
      subjectType: 'supplier_po',
      subjectId: input.poId,
    }
  },
}

registerAction(definition)
export default definition
