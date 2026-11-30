import 'server-only'
import { fillTemplate, replyReferences } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { clientThread, paragraphsHtml, type ClientThread } from '../../enquiry/client-thread'
import { blockReason, enquiryDenyList, scanClientBound } from '../../identity/client-bound'
import { markRelayed } from '../../sourcing/relay'
import {
  PROMPT_VERSION,
  relayQuestionsSchema,
  relayQuestionsUser,
  SYSTEM_PARTS,
  type RelayQuestionsOut,
} from '../prompts/relay-supplier-questions.v1'
import { registerAction } from '../registry'
import type { ActionDefinition, Check, OutboundDraft, ProposalDraft } from '../types'

/**
 * Action #14 `relay_supplier_questions` (S14-T06, board 108; seeded Draft and ask, Do and tell only under
 * Hands-off). One email to the client per enquiry bundling every supplier question still open, from sales@ in the
 * client's thread. Sonnet rewrites each question in the client's terms from the question and the line alone (it
 * never sees a supplier's name, reference or price); code fills the signed-off template. The reverse identifier
 * check (S09's client-bound scan, plus our IH-RFQ refs) runs on the proposal, again on the exact approved text and
 * in the send gate: a supplier's name, alias, domain, address, quote reference or a price blocks. Once it has left,
 * each question becomes a client question (so S09 matches the client's answer) and the suppliers' reply-by stays
 * paused until the answer is shared back (#15).
 */
interface RelayQuestion {
  id: string
  question: string
  quote: string
  spanId: string | null
  lineId: string | null
  lineNo: number | null
  line: string | null
  supplier: string
  rfqRef: string
  source: { who: string; at: string; subject: string; text: string; threadId: string | null }
}

export interface RelayInput {
  enquiryId: string
  ref: string
  clientName: string
  questions: RelayQuestion[]
  openEarlier: Array<{ lineNo: number | null; question: string; state: string }>
  thread: ClientThread
  template: { subject: string; body: string } | null
  deny: Awaited<ReturnType<typeof enquiryDenyList>>
}

export interface RelayOut {
  rows: Array<{ id: string; clientWording: string }>
  subject: string
  body: string
  missing: string[]
}

const RFQ_REF = /\bIH-RFQ-\d{4}-P\d{2,}\b/i
const AT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function reasonFor(text: string, deny: RelayInput['deny']): string | null {
  return (
    blockReason(scanClientBound(text, deny)) ??
    (RFQ_REF.test(text)
      ? 'The email carries an IH-RFQ reference: suppliers’ refs never reach the client.'
      : null)
  )
}

async function gatherRelay(enquiryId: string): Promise<RelayInput> {
  const [e, rows, earlier, thread, template, deny] = await Promise.all([
    opsDb.enquiry.findUniqueOrThrow({
      where: { id: enquiryId },
      select: { id: true, ref: true, client: { select: { name: true } } },
    }),
    opsDb.supplierQuestion.findMany({
      where: { status: 'received', answerText: null, recipient: { rfq: { enquiryId } } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        question: true,
        quoteSpan: true,
        line: { select: { id: true, no: true, description: true } },
        recipient: {
          select: { supplier: { select: { name: true } }, rfq: { select: { ref: true } } },
        },
        sourceMessage: {
          select: { fromName: true, sentAt: true, subject: true, bodyText: true, threadId: true },
        },
      },
    }),
    opsDb.clientQuestion.findMany({
      where: { enquiryId, status: { in: ['sent', 'answered'] } },
      orderBy: { createdAt: 'asc' },
      select: {
        question: true,
        status: true,
        sentAt: true,
        answeredAt: true,
        line: { select: { no: true } },
      },
    }),
    clientThread(enquiryId),
    opsDb.emailTemplate.findUnique({
      where: { key: 'supplier_question_relay' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
    enquiryDenyList(enquiryId),
  ])
  const day = (d: Date | null) => (d ? AT.format(d).split(',')[0]! : '')
  return {
    enquiryId: e.id,
    ref: e.ref,
    clientName: e.client?.name ?? 'the client',
    questions: rows.map((q) => {
      const span = q.quoteSpan as { spanId?: string; quote?: string } | null
      return {
        id: q.id,
        question: q.question,
        quote: span?.quote ?? q.question,
        spanId: span?.spanId ?? null,
        lineId: q.line?.id ?? null,
        lineNo: q.line?.no ?? null,
        line: q.line?.description ?? null,
        supplier: q.recipient.supplier.name,
        rfqRef: q.recipient.rfq.ref,
        source: {
          who: q.sourceMessage.fromName ?? q.recipient.supplier.name,
          at: AT.format(q.sourceMessage.sentAt),
          subject: q.sourceMessage.subject ?? '',
          text: (q.sourceMessage.bodyText ?? '').slice(0, 1_000),
          threadId: q.sourceMessage.threadId,
        },
      }
    }),
    openEarlier: earlier.map((c) => ({
      lineNo: c.line?.no ?? null,
      question: c.question,
      state:
        c.status === 'answered'
          ? `Answered ${day(c.answeredAt)}`
          : `With client · ${Math.max(1, Math.round((Date.now() - (c.sentAt ?? new Date()).getTime()) / 86_400_000))} day`,
    })),
    thread,
    template: template ? { subject: template.subjectTemplate, body: template.bodyTemplate } : null,
    deny,
  }
}

function render(input: RelayInput, out: RelayQuestionsOut): RelayOut {
  const list = input.questions
    .map((q, i) => `${i + 1}. ${out.rows.find((r) => r.id === q.id)?.clientWording ?? q.question}`)
    .join('\n')
  const values = {
    salutation: input.thread.salutation,
    client_subject: (input.thread.source?.subject ?? input.ref).replace(
      /^\s*((re|fwd?|fw)\s*:\s*)+/i,
      ''
    ),
    intro: out.intro,
    questions: list,
    open_reminder: out.openReminder,
  }
  const subject = input.template
    ? fillTemplate(input.template.subject, values)
    : { text: `Re: ${values.client_subject}`, missing: [] }
  const body = input.template
    ? fillTemplate(input.template.body, values)
    : { text: '', missing: ['template'] }
  const missing = [...subject.missing, ...body.missing.filter((m) => m !== 'open_reminder')]
  return {
    rows: out.rows,
    subject: subject.text.replace(/^RE:/, 'Re:'),
    body: body.text
      .replace(/\{open_reminder\}\n?/, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    missing,
  }
}

const definition: ActionDefinition<RelayInput, RelayOut> = {
  key: 'relay_supplier_questions',
  group: 'sourcing',
  aiPurpose: 'draft',
  external: true,
  concurrencyGroup: 'sourcing',
  surface: 'review',

  estimate: (input) => ({
    chars: input.questions.reduce((n, q) => n + q.question.length + 200, 800),
    maxTokens: 1_500,
  }),

  async gather({ request }) {
    const input = await gatherRelay(request.subjectId)
    return { input, versions: { questions: input.questions.map((q) => q.id).join(',') } }
  },

  async propose(input, ai) {
    if (!input.questions.length)
      return {
        ok: false,
        reason: 'invalid',
        detail: 'No supplier question is waiting',
        costUsd: '0.000000',
        callIds: [],
      }
    const res = await ai.call({
      route: 'draft',
      system: SYSTEM_PARTS,
      user: relayQuestionsUser({
        questions: input.questions.map((q) => ({
          id: q.id,
          lineNo: q.lineNo,
          line: q.line,
          question: q.question,
        })),
        openEarlier: input.openEarlier.filter((c) => c.state.startsWith('With client')),
      }),
      zod: relayQuestionsSchema,
      maxTokens: 1_500,
      promptVersion: PROMPT_VERSION,
    })
    if (!res.ok)
      return {
        ok: false,
        reason: res.reason,
        detail: res.detail ?? '',
        costUsd: res.costUsd ?? '0.000000',
        callIds: res.callIds ?? [],
      }
    return {
      ok: true,
      out: render(input, res.value),
      costUsd: res.costUsd,
      model: res.model,
      promptVersion: PROMPT_VERSION,
      callIds: res.callIds,
    }
  },

  async verify(out, input) {
    const suppliers = [...new Set(input.questions.map((q) => q.supplier))]
    const text = `${out.subject}\n${out.body}`
    const reason = reasonFor(text, input.deny)
    // What the suppliers' own words carried that the email does not: the proof the names were removed.
    const inQuotes = [
      ...new Set(
        input.questions.flatMap((q) => [
          q.supplier,
          ...scanClientBound(q.quote, input.deny).identity.map((h) => h.term),
        ])
      ),
    ]
    const removed = inQuotes.filter((t) => !text.toLowerCase().includes(t.toLowerCase()))
    const checks: Check[] = [
      {
        label: `Bundled ${input.questions.length} question${input.questions.length === 1 ? '' : 's'} from ${suppliers.length} supplier${suppliers.length === 1 ? '' : 's'}`,
        status: 'pass',
      },
      reason
        ? { label: 'Supplier names and references removed', status: 'fail', detail: reason }
        : {
            label: 'Supplier names and references removed',
            status: 'pass',
            detail: `${removed.length} found: ${removed.slice(0, 4).join(', ')}`,
          },
      input.thread.source?.inSales
        ? { label: 'Sent in the client’s thread', status: 'pass', detail: out.subject }
        : {
            label: 'A new message from sales@',
            status: 'warn',
            detail: 'Only purchase@ holds the client’s thread',
          },
      { label: 'Reply-by dates pause until the answer is in', status: 'pass' },
      ...(out.missing.length
        ? [
            {
              label: 'Template complete',
              status: 'fail' as const,
              detail: `Missing ${out.missing.join(', ')}`,
            },
          ]
        : []),
    ]
    const bad =
      !!reason || out.missing.length > 0 || !input.thread.mailbox || !input.thread.source?.to
    return {
      out,
      checks,
      confidence: bad ? 'unsure' : 'sure',
      ...(bad
        ? { unsure: [{ field: 'identity', why: reason ?? 'The email is not complete' }] }
        : {}),
    }
  },

  toProposal(v, input): ProposalDraft {
    const suppliers = [...new Set(input.questions.map((q) => q.supplier))]
    const bySupplier = suppliers.map((s) => input.questions.filter((q) => q.supplier === s))
    const text = `${v.out.subject}\n${v.out.body}`
    const inQuotes = [
      ...new Set(
        input.questions.flatMap((q) => [
          q.supplier,
          ...scanClientBound(q.quote, input.deny).identity.map((h) => h.term),
        ])
      ),
    ]
    return {
      headline: `Ask ${input.clientName} ${input.questions.length} question${input.questions.length === 1 ? '' : 's'} from ${suppliers.length} supplier${suppliers.length === 1 ? '' : 's'} in one email.`,
      reasons: [
        ...bySupplier.map((qs) => ({
          text: `${qs[0]!.supplier} asked ${qs.length === 1 ? '1 question' : `${qs.length} questions`}${qs[0]!.lineNo ? ` on line ${[...new Set(qs.map((q) => q.lineNo).filter(Boolean))].join(', ')}` : ''}.`,
          ...(qs.some((q) => q.spanId)
            ? {
                spanIds: qs
                  .map((q) => q.spanId)
                  .filter((x): x is string => !!x)
                  .slice(0, 6),
              }
            : {}),
        })),
        ...input.openEarlier
          .filter((c) => c.state.startsWith('With client'))
          .slice(0, 2)
          .map((c) => ({
            text: `The line ${c.lineNo ?? ''} question went to the client earlier; it is mentioned, not asked again.`.replace(
              'line  ',
              ''
            ),
          })),
      ].slice(0, 6),
      preview: {
        mailbox: input.thread.mailbox?.address ?? null,
        to: [input.thread.source?.to || 'client@example.invalid'],
        subject: v.out.subject,
        text: v.out.body,
        relay: {
          rows: input.questions.map((q, i) => ({
            n: i + 1,
            supplier: q.supplier,
            lineNo: q.lineNo,
            rfqRef: q.rfqRef,
            asked: q.quote,
            client: v.out.rows.find((r) => r.id === q.id)?.clientWording ?? q.question,
          })),
          sources: input.questions.slice(0, 10).map((q) => ({
            who: q.source.who,
            at: q.source.at,
            subject: q.source.subject,
            text: q.source.text,
            highlight: q.quote,
            threadId: q.source.threadId,
          })),
          open: [
            ...input.openEarlier.slice(0, 6).map((c) => ({
              label: `Line ${c.lineNo ?? '—'} · ${c.question.slice(0, 60)}`,
              state: c.state,
            })),
            {
              label: `Line${new Set(input.questions.map((q) => q.lineNo)).size === 1 ? '' : 's'} ${[...new Set(input.questions.map((q) => q.lineNo).filter(Boolean))].join(', ')} · ${input.questions.length} question${input.questions.length === 1 ? '' : 's'}`,
              state: 'This card',
            },
          ],
          removed: inQuotes
            .filter((t) => !text.toLowerCase().includes(t.toLowerCase()))
            .slice(0, 20),
        },
      } as never,
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.unsure?.[0]?.why ?? null,
      onApproveText: `sends from ${input.thread.mailbox?.address ?? 'sales@'} in the client’s thread after the 5-minute undo; the suppliers’ reply-by dates stay paused until the answer is shared back.`,
    }
  },

  async effect() {
    return { note: 'Questions relayed to the client', undoable: false }
  },

  async approvalCheck(email, request) {
    if (!request.enquiryId) return null
    return reasonFor(`${email.subject}\n${email.body}`, await enquiryDenyList(request.enquiryId))
  },

  outbound(v, input): OutboundDraft | null {
    const t = input.thread
    if (v.out.missing.length || !t.mailbox || !t.source?.to) return null
    if (reasonFor(`${v.out.subject}\n${v.out.body}`, input.deny)) return null
    const inThread = t.source.inSales
    return {
      kind: 'supplier_question_relay',
      mailboxId: t.mailbox.id,
      to: [t.source.to],
      subject: inThread ? v.out.subject : v.out.subject.replace(/^Re:\s*/i, ''),
      bodyHtml: paragraphsHtml(v.out.body),
      bodyText: v.out.body,
      threadId: inThread ? t.source.threadId : null,
      ...(inThread && t.source.rfcMessageId
        ? {
            inReplyToRfcId: t.source.rfcMessageId,
            referencesRfcIds: replyReferences(t.source.referencesRfcIds, t.source.rfcMessageId),
          }
        : {}),
      enquiryId: input.enquiryId,
      ...(t.contact ? { contactId: t.contact.id } : {}),
      subjectType: 'enquiry',
      subjectId: input.enquiryId,
    }
  },

  async onSent(tx: Prisma.TransactionClient, action) {
    const out = await tx.outboundEmail.findFirst({
      where: { actionId: action.id, status: 'sent' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, sentAt: true },
    })
    await markRelayed(tx, {
      enquiryId: action.request.subjectId,
      actionId: action.id,
      rows: action.output.rows,
      sentAt: out?.sentAt ?? new Date(),
      outboundId: out?.id ?? null,
      actor: action.decidedById ? { kind: 'user', id: action.decidedById } : { kind: 'assistant' },
    })
    return undefined
  },

  async currentVersions(request) {
    const rows = await opsDb.supplierQuestion.findMany({
      where: {
        status: 'received',
        answerText: null,
        recipient: { rfq: { enquiryId: request.subjectId } },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    })
    return { questions: rows.map((q) => q.id).join(',') }
  },
}

registerAction(definition)
export default definition
