import 'server-only'
import { fillTemplate, type ScanHit } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { clientThread } from '../../enquiry/client-thread'
import { enquiryDenyList, scanClientBound } from '../../identity/client-bound'
import { writeTracked } from '../write-tracked'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * Board 42 hold · the note to the client's inspector (`client_tpi_notice`, S25-T02; Draft and ask ×3). From sales@ in
 * the client's thread, template `client_tpi_notice`: the inspection of the client's order is on hold while the
 * manufacturer completes the named items, and a new date follows. The reverse identifier check keeps the supplier's
 * name and references out; the items are generic ("corrected material certificates"), never a supplier's words.
 */
export interface TpiInput {
  inspectionId: string
  status: string
  clientPo: string
  items: string
  enquiryId: string
  thread: {
    mailboxId: string
    mailbox: string
    threadId: string | null
    to: string[]
    subject: string
    inReplyTo: string | null
    references: string[]
  } | null
  contact: { id: string | null; firstName: string | null }
  template: { subject: string; body: string } | null
  deny: Awaited<ReturnType<typeof enquiryDenyList>>
  supplierTerms: string[]
  ownerName: string | null
}
export interface TpiOut {
  inspectionId: string
  subject: string
  body: string
  missing: string[]
  hits: ScanHit[]
}

async function gather(inspectionId: string): Promise<TpiInput> {
  const i = await opsDb.inspection.findUniqueOrThrow({
    where: { id: inspectionId },
    select: {
      id: true,
      status: true,
      items: { where: { result: 'fail' }, select: { id: true } },
      docChecks: { where: { ok: false, status: { not: 'not_applicable' } }, select: { id: true } },
      supplierPo: {
        select: {
          number: true,
          supplier: { select: { name: true } },
          order: {
            select: {
              clientPoNumber: true,
              enquiryId: true,
              enquiry: { select: { owner: { select: { name: true } } } },
            },
          },
        },
      },
    },
  })
  const o = i.supplierPo.order
  const [thread, tpl, deny] = await Promise.all([
    clientThread(o.enquiryId),
    opsDb.emailTemplate.findUnique({
      where: { key: 'client_tpi_notice' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    enquiryDenyList(o.enquiryId),
  ])
  const parts = [
    ...(i.docChecks.length ? ['corrected material certificates'] : []),
    ...(i.items.length
      ? [
          `${i.items.length === 1 ? 'one inspection point' : `${i.items.length} inspection points`} to be presented again`,
        ]
      : []),
  ]
  return {
    inspectionId: i.id,
    status: i.status,
    clientPo: o.clientPoNumber,
    items: parts.join(' and ') || 'the open inspection points',
    enquiryId: o.enquiryId,
    thread:
      thread.mailbox && thread.contact?.email
        ? {
            mailboxId: thread.mailbox.id,
            mailbox: thread.mailbox.address,
            threadId: thread.source?.threadId ?? null,
            to: [thread.contact.email],
            subject: thread.source?.subject ?? `Your order ${o.clientPoNumber}`,
            inReplyTo: thread.source?.rfcMessageId ?? null,
            references: thread.source?.referencesRfcIds ?? [],
          }
        : null,
    contact: { id: thread.contact?.id ?? null, firstName: thread.contact?.firstName ?? null },
    template: tpl ? { subject: tpl.subjectTemplate, body: tpl.bodyTemplate } : null,
    deny,
    supplierTerms: [i.supplierPo.supplier.name, i.supplierPo.number].filter(
      (x): x is string => !!x
    ),
    ownerName: o.enquiry.owner?.name ?? null,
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

const definition: ActionDefinition<TpiInput, TpiOut> = {
  key: 'client_tpi_notice',
  group: 'orders',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const input = await gather(request.subjectId)
    return { input, versions: { status: input.status } }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input) {
    const values = {
      contact_first_name: input.contact.firstName ?? 'Sir or Madam',
      original_subject: (input.thread?.subject ?? '').replace(/^(\s*re:\s*)+/i, ''),
      client_po: input.clientPo,
      items: input.items,
      owner_name: input.ownerName ?? 'Indus Hydraulics',
    }
    const subject = input.template
      ? fillTemplate(input.template.subject, values)
      : { text: `RE: ${values.original_subject}`, missing: [] as string[] }
    const body = input.template
      ? fillTemplate(input.template.body, values)
      : { text: '', missing: ['template'] }
    const text = body.text.replace(/\n{3,}/g, '\n\n').trim()
    const all = `${subject.text}\n${text}`
    const scan = scanClientBound(all, input.deny)
    const lower = all.toLowerCase()
    const supplierHits: ScanHit[] = input.supplierTerms
      .filter((t) => t.trim().length > 2 && lower.includes(t.toLowerCase()))
      .map((t) => ({ term: t, kind: 'supplier', index: lower.indexOf(t.toLowerCase()) }))
    return {
      ok: true,
      out: {
        inspectionId: input.inspectionId,
        subject: subject.text,
        body: text,
        missing: [...new Set([...subject.missing, ...body.missing])],
        hits: [...scan.identity, ...scan.money.filter((m) => m.kind === 'margin'), ...supplierHits],
      },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out, input) {
    const checks: Check[] = [
      input.status === 'hold'
        ? { label: 'The inspection is on hold', status: 'pass' }
        : { label: 'The inspection is on hold', status: 'fail', detail: 'The hold has lifted' },
      out.hits.length
        ? {
            label: 'No supplier names, references, costs or margins',
            status: 'fail',
            detail: out.hits.map((h) => h.term).join(', '),
          }
        : { label: 'No supplier names, references, costs or margins', status: 'pass' },
      input.thread
        ? {
            label: 'In the client’s thread, from sales@',
            status: 'pass',
            detail: input.thread.mailbox,
          }
        : {
            label: 'In the client’s thread, from sales@',
            status: 'fail',
            detail: 'No client email or sales mailbox',
          },
    ]
    const ok = input.status === 'hold' && !out.hits.length && !!input.thread && !out.missing.length
    return {
      out,
      checks,
      confidence: ok ? 'sure' : 'unsure',
      ...(ok ? {} : { unsure: [{ field: 'email', why: 'The note cannot go as drafted' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    return {
      headline: `Tell the client the inspection of ${input.clientPo} is on hold`,
      reasons: [{ text: `Waiting for ${input.items}.` }],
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
      onApproveText: `Sends from ${input.thread?.mailbox ?? 'sales@'} in the client’s thread in 5 minutes.`,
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
        changes: [{ field: 'hold.client_notice', before: null, after: 'sent', kind: 'other' }],
        note: 'Client told the inspection is on hold',
      },
      async () => undefined
    )
    return { note: 'Client note scheduled', undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    if (!input.thread || v.out.missing.length || v.out.hits.length) return null
    return {
      kind: 'client_tpi_notice',
      mailboxId: input.thread.mailboxId,
      to: input.thread.to,
      subject: v.out.subject,
      bodyHtml: html(v.out.body),
      bodyText: v.out.body,
      threadId: input.thread.threadId,
      ...(input.thread.inReplyTo
        ? {
            inReplyToRfcId: input.thread.inReplyTo,
            referencesRfcIds: [...input.thread.references, input.thread.inReplyTo],
          }
        : {}),
      enquiryId: input.enquiryId,
      contactId: input.contact.id,
      subjectType: 'inspection',
      subjectId: input.inspectionId,
    }
  },
}

registerAction(definition)
export default definition
