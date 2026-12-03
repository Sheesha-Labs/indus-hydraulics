import 'server-only'
import {
  CERTIFICATE_WORD,
  fillTemplate,
  replyReferences,
  type CertificateKind,
  type ScanHit,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { checkSupplierBound } from '../../identity/supplier-bound'
import { writeTracked } from '../write-tracked'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * Board 42 hold · corrected certificates (`inspection_certificate_query`, S25-T02; Draft and ask ×3). From purchase@
 * in the PO's thread, template `inspection_certificate_query`: each failing certificate check, as the code wrote it
 * ("Line 2 MTC: Covers 5 of 6 sets"). The identifier check keeps every client's identity out. No model call.
 */
export interface CertQueryInput {
  inspectionId: string
  poId: string
  number: string | null
  supplierName: string
  status: string
  issues: string[]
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
  enquiryId: string
  ownerName: string | null
}
export interface CertQueryOut {
  inspectionId: string
  subject: string
  body: string
  missing: string[]
  hits: ScanHit[]
}

async function gather(inspectionId: string): Promise<CertQueryInput> {
  const i = await opsDb.inspection.findUniqueOrThrow({
    where: { id: inspectionId },
    select: {
      id: true,
      status: true,
      docChecks: {
        where: { ok: false, status: { not: 'not_applicable' } },
        select: { documentKind: true, against: true, checkResult: true },
      },
      supplierPo: {
        select: {
          id: true,
          number: true,
          sentOutboundId: true,
          supplier: { select: { name: true } },
          contact: { select: { id: true, email: true, name: true } },
          order: { select: { enquiryId: true } },
        },
      },
    },
  })
  const po = i.supplierPo
  const [sent, mailbox, tpl, helper] = await Promise.all([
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
      where: { key: 'inspection_certificate_query' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    opsDb.user.findFirst({
      where: { status: 'active', role: 'helper' },
      orderBy: { createdAt: 'asc' },
      select: { name: true },
    }),
  ])
  return {
    inspectionId: i.id,
    poId: po.id,
    number: po.number,
    supplierName: po.supplier.name,
    status: i.status,
    issues: i.docChecks.map(
      (c) =>
        `${c.against ?? 'Whole PO'} ${CERTIFICATE_WORD[c.documentKind as CertificateKind] ?? c.documentKind}: ${c.checkResult ?? 'Not received'}`
    ),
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
    enquiryId: po.order.enquiryId,
    ownerName: helper?.name ?? 'Purchasing',
  }
}

const html = (text: string) =>
  text
    .split(/\n{2,}/)
    .map(
      (p) =>
        `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`
    )
    .join('')

const definition: ActionDefinition<CertQueryInput, CertQueryOut> = {
  key: 'inspection_certificate_query',
  group: 'orders',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gather(request.subjectId)
    return { input, versions: { status: input.status, issues: input.issues.join('|') } }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    const values = {
      contact_first_name: input.contact.firstName ?? 'Sir or Madam',
      original_subject: input.thread?.subject ?? 'Purchase order',
      po_number: input.number ?? 'our purchase order',
      issues: input.issues.map((x) => `- ${x}`).join('\n'),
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
        inspectionId: input.inspectionId,
        subject: `Re: ${subject.text.replace(/^(\s*re:\s*)+/i, '')}`,
        body: text,
        missing: [...new Set([...subject.missing, ...body.missing])],
        hits: check.hits,
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const checks: Check[] = [
      input.issues.length
        ? {
            label: 'A certificate check failed',
            status: 'pass',
            detail: `${input.issues.length} to correct`,
          }
        : {
            label: 'A certificate check failed',
            status: 'fail',
            detail: 'Every certificate checks ok',
          },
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
    const ok = input.issues.length > 0 && !out.hits.length && !!input.thread && !out.missing.length
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok ? {} : { unsure: [{ field: 'email', why: 'The request cannot go as drafted' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: `Ask ${input.supplierName} for corrected certificates on ${input.number ?? 'the PO'}`,
      reasons: [
        { text: `The inspection is on hold: ${input.issues.join('; ') || 'certificates'}.` },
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
    await writeTracked(
      tx,
      {
        actor: { kind: 'assistant' },
        actionId: ctx.actionId,
        subjectType: 'inspection',
        subjectId: verified.out.inspectionId,
        changes: [{ field: 'hold.certificate_query', before: null, after: 'sent', kind: 'other' }],
        note: 'Corrected certificates requested',
      },
      async () => undefined
    )
    return { note: 'Certificate request scheduled', undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    if (!input.thread || v.out.missing.length || v.out.hits.length) return null
    return {
      kind: 'supplier_query',
      mailboxId: input.thread.mailboxId,
      to: input.thread.to,
      subject: v.out.subject,
      bodyHtml: html(v.out.body),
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
