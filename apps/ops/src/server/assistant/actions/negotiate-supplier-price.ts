import 'server-only'
import { formatDecimal, replyReferences } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { checkSupplierBound, supplierBoundReason } from '../../identity/supplier-bound'
import { replySubject } from '../../mail/reply'
import { threadVersion } from '../../mail/thread-version'
import { registerAction } from '../registry'
import type { ActionDefinition, OutboundDraft, ProposalDraft } from '../types'
import { writeTracked } from '../write-tracked'

/**
 * `negotiate_supplier_price` (S16-T06, boards 151 and 107; Draft and ask in every mode). "Ask for better price" in
 * the supplier's own RFQ thread from purchase@ (OutboundKind supplier_query, Cc per its sending rule). The wording
 * is the `supplier_price_ask` template filled by code: our RFQ ref, the supplier's own item numbers and its own
 * prices, and an optional target the person typed (Indus's own figure). No model writes it. The identifier check
 * runs here, at approval and in the send gate. The answer is read by #17: a revised price is quote v2 (Compare
 * re-lands it and says "supplier revised"); the same prices again mark the ask "no change".
 *
 * Request: subject supplier_quote = the quote; sourceVersion `ask:<quote line ids, dot-separated>@<ms>`; hint = the
 * target sentence, if any.
 */
export interface PriceAskInput {
  quoteId: string
  enquiryId: string
  supplier: string
  mailboxId: string
  mailboxAddress: string
  threadId: string
  rfcMessageId: string | null
  referencesRfcIds: string[]
  to: string
  firstName: string | null
  originalSubject: string
  rfqRef: string
  lines: { no: number; text: string }[]
  target: string | null
  replyBy: string
  template: { subject: string; body: string } | null
}

export interface PriceAskOut {
  subject: string
  text: string
  problem: string | null
  check: { passed: boolean; reason: string | null }
}

const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

function fill(t: string, vars: Record<string, string>): string {
  return t.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '')
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function priceAskText(i: PriceAskInput): { subject: string; text: string } {
  const t = i.template!
  const vars = {
    salutation: i.firstName ? `Dear ${i.firstName},` : 'Dear Sir or Madam,',
    original_subject: i.originalSubject.replace(/^(re|aw|fw|fwd):\s*/i, ''),
    rfq_ref: i.rfqRef,
    lines: i.lines.map((l) => `- ${l.text}`).join('\n'),
    target: i.target ? `${i.target.trim().replace(/\.?$/, '.')}\n\n` : '',
    reply_by: i.replyBy,
  }
  return { subject: fill(t.subject, vars), text: fill(t.body, vars) }
}

const definition: ActionDefinition<PriceAskInput, PriceAskOut> = {
  key: 'negotiate_supplier_price',
  group: 'quotes',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'mail',
  surface: 'review',
  requestableOn: ['supplier_quote'],

  estimate: () => ({ chars: 0, maxTokens: 0 }),

  async gather({ request }) {
    const ids = String(request.sourceVersion)
      .split('@')[0]!
      .replace(/^ask:/, '')
      .split('.')
      .filter(Boolean)
    const q = await opsDb.supplierQuote.findUniqueOrThrow({
      where: { id: request.subjectId },
      select: {
        id: true,
        enquiryId: true,
        currency: true,
        supplier: { select: { name: true } },
        rfq: { select: { ref: true } },
        recipient: { select: { contact: { select: { name: true, email: true } } } },
        sources: {
          where: { messageId: { not: null } },
          orderBy: { createdAt: 'asc' },
          take: 1,
          select: {
            message: {
              select: {
                mailboxId: true,
                threadId: true,
                rfcMessageId: true,
                referencesRfcIds: true,
                fromAddress: true,
                fromName: true,
                subject: true,
                mailbox: { select: { address: true } },
              },
            },
          },
        },
        lines: {
          where: {
            enquiryLineId: { not: null },
            unitPrice: { not: null },
            ...(ids.length ? { id: { in: ids } } : {}),
          },
          select: {
            supplierItemNo: true,
            offeredPartNo: true,
            offeredDescription: true,
            unitPrice: true,
            enquiryLine: { select: { no: true } },
          },
        },
      },
    })
    const m = q.sources[0]?.message
    if (!m) throw new Error('A quote entered by hand has no supplier thread to ask in')
    const template = await opsDb.emailTemplate.findUnique({
      where: { key: 'supplier_price_ask' },
      select: { subjectTemplate: true, bodyTemplate: true },
    })
    const name = q.recipient?.contact?.name ?? m.fromName
    return {
      input: {
        quoteId: q.id,
        enquiryId: q.enquiryId,
        supplier: q.supplier.name,
        mailboxId: m.mailboxId,
        mailboxAddress: m.mailbox.address,
        threadId: m.threadId,
        rfcMessageId: m.rfcMessageId,
        referencesRfcIds: m.referencesRfcIds,
        to: (q.recipient?.contact?.email ?? m.fromAddress).toLowerCase(),
        firstName: name ? (name.split(/\s+/)[0] ?? null) : null,
        originalSubject: m.subject ?? `RFQ ${q.rfq?.ref ?? ''}`,
        rfqRef: q.rfq?.ref ?? 'our RFQ',
        // Only the supplier's own item numbers and prices: never the client's part numbers or line descriptions.
        lines: q.lines
          .sort((a, b) => (a.enquiryLine?.no ?? 0) - (b.enquiryLine?.no ?? 0))
          .map((l) => ({
            no: l.enquiryLine?.no ?? 0,
            text: `${l.supplierItemNo ?? l.offeredPartNo ?? l.offeredDescription ?? 'Your item'}: ${q.currency ?? ''} ${formatDecimal(l.unitPrice!.toString(), 2).digits}`.trim(),
          })),
        target: request.hint?.trim() || null,
        replyBy: DAY.format(new Date(Date.now() + 2 * 86_400_000)),
        template: template
          ? { subject: template.subjectTemplate, body: template.bodyTemplate }
          : null,
      },
      versions: { quote: q.id, lines: ids.join('.'), thread: await threadVersion(m.threadId) },
    }
  },

  async propose(input) {
    const problem = !input.template
      ? 'The wording is missing in Settings › Templates'
      : !input.lines.length
        ? 'No priced line to ask about'
        : null
    const t =
      input.template && !problem
        ? priceAskText(input)
        : { subject: replySubject(input.originalSubject), text: '' }
    const c = problem
      ? { passed: true, reason: null }
      : await checkSupplierBound(`${t.subject}\n${t.text}`)
    const reason = 'hits' in c ? supplierBoundReason(c) : null
    return {
      ok: true,
      out: { subject: t.subject, text: t.text, problem, check: { passed: c.passed, reason } },
      costUsd: '0.000000',
      model: null,
      promptVersion: null,
      callIds: [],
    }
  },

  async verify(out) {
    return {
      out,
      checks: [
        { label: 'In the supplier’s thread from purchase@', status: 'pass' as const },
        out.check.passed
          ? { label: 'Identifier check passed', status: 'pass' as const }
          : {
              label: 'Identifier check',
              status: 'fail' as const,
              detail: out.check.reason ?? 'A client identifier is in the text',
            },
        {
          label: 'Wording from the template',
          status: out.problem ? ('fail' as const) : ('pass' as const),
        },
      ],
      confidence: out.problem || !out.check.passed ? 'unsure' : 'sure',
      ...(out.problem || !out.check.passed
        ? {
            unsure: [
              { field: 'email', why: out.problem ?? out.check.reason ?? 'identifier check' },
            ],
          }
        : {}),
    }
  },

  toProposal(v, input): ProposalDraft {
    const nos = input.lines.map((l) => l.no)
    return {
      headline: `Ask ${input.supplier} for a better price on line${nos.length === 1 ? '' : 's'} ${nos.join(' and ')}`,
      reasons: [
        { text: 'Other quotes on these lines are close, or the price is above what was last won' },
        ...(input.target ? [{ text: `Target given: ${input.target}` }] : []),
      ],
      preview: {
        mailbox: input.mailboxAddress,
        to: [input.to],
        subject: v.out.subject,
        text: v.out.text,
      },
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.out.problem ?? (v.out.check.passed ? null : v.out.check.reason),
      onApproveText: `Sends from ${input.mailboxAddress} in the supplier's thread`,
    }
  },

  async effect(tx, v, ctx) {
    const before = await tx.supplierQuote.findUniqueOrThrow({
      where: { id: ctx.request.subjectId },
      select: { priceAskOutcome: true },
    })
    await writeTracked(
      tx,
      {
        actor: ctx.decidedById ? { kind: 'user', id: ctx.decidedById } : { kind: 'assistant' },
        actionId: ctx.actionId,
        subjectType: 'supplier_quote',
        subjectId: ctx.request.subjectId,
        changes: [
          {
            field: 'priceAskOutcome',
            before: before.priceAskOutcome,
            after: 'pending',
            kind: 'supplier',
          },
        ],
        note: 'Asked the supplier for a better price',
      },
      (t) =>
        t.supplierQuote.update({
          where: { id: ctx.request.subjectId },
          data: { priceAskedAt: new Date(), priceAskOutcome: 'pending' },
        })
    )
    void v
    return { note: 'Asked the supplier for a better price', undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    if (v.out.problem || !v.out.check.passed) return null
    return {
      kind: 'supplier_query',
      mailboxId: input.mailboxId,
      to: [input.to],
      subject: v.out.subject.startsWith('RE:')
        ? v.out.subject
        : replySubject(input.originalSubject),
      bodyHtml: v.out.text
        .split('\n\n')
        .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
        .join(''),
      bodyText: v.out.text,
      threadId: input.threadId,
      ...(input.rfcMessageId
        ? {
            inReplyToRfcId: input.rfcMessageId,
            referencesRfcIds: replyReferences(input.referencesRfcIds, input.rfcMessageId),
          }
        : {}),
      subjectType: 'supplier_quote',
      subjectId: input.quoteId,
    }
  },
}

registerAction(definition)
export default definition
