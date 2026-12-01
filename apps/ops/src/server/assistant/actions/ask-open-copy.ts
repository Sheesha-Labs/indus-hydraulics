import 'server-only'
import { opsDb } from '@indus/ops-db'
import {
  checkNote,
  fillNote,
  replyReferences,
  shortNoteSchema,
  type StoredMailFlags,
} from '@indus/ops-core'
import { replySubject } from '../../mail/reply'
import { threadVersion } from '../../mail/thread-version'
import { askOpenCopyUser, PROMPT_VERSION, SYSTEM_PARTS } from '../prompts/ask-open-copy.v1'
import { creditHoldContext } from '../guardrail-context'
import { registerAction } from '../registry'
import type { ActionDefinition, OutboundDraft, ProposalDraft } from '../types'

/**
 * `ask_open_copy` (S05-T07, board 97 state 3, Draft and ask): a password-protected attachment we cannot read.
 * Sonnet (ask-open-copy@1) drafts a two-sentence reply in the same thread, from the mailbox holding it, asking
 * for an unprotected copy; code fills the file names. A person approves it in Review (S06), and the send queue
 * does the rest. Nothing is sent from here.
 */
export interface AskOpenCopyInput {
  messageId: string
  mailboxId: string
  mailboxAddress: string
  threadId: string
  rfcMessageId: string | null
  referencesRfcIds: string[]
  fromAddress: string
  fromName: string | null
  subject: string
  files: string[]
  /** S15-T03: why we ask. A password-protected file (S05) is drafted by the model; the quote reasons use wording. */
  reason: AskReason
  /** S15: the quote asked about, its lines with an unclear currency, and the template wording. */
  quoteId: string | null
  lines: string[]
  template: { subject: string; body: string } | null
}

export type AskReason = 'password_protected' | 'currency_unclear' | 'clearer_copy' | 'question'

const TEMPLATE_FOR: Record<Exclude<AskReason, 'password_protected'>, string> = {
  currency_unclear: 'supplier_query_currency',
  clearer_copy: 'supplier_query_clearer_copy',
  question: 'supplier_query_question',
}

/** `currency:<quoteId>` / `clearer:<quoteId>` on a supplier_quote subject (S15); a message is S05's open copy. */
export function askReasonOf(subjectType: string, sourceVersion: string | number): AskReason {
  if (subjectType !== 'supplier_quote') return 'password_protected'
  const v = String(sourceVersion)
  return v.startsWith('currency')
    ? 'currency_unclear'
    : v.startsWith('question')
      ? 'question'
      : 'clearer_copy'
}

function fill(t: string, vars: Record<string, string>): string {
  return t.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '')
}

/** The S15 wording: salutation, the subject in the thread and the lines asked about, filled by code. */
export function quoteQueryText(input: AskOpenCopyInput): { subject: string; text: string } {
  const t = input.template!
  const vars = {
    salutation: input.fromName ? `Dear ${input.fromName.split(/\s+/)[0]},` : 'Dear Sir or Madam,',
    original_subject: input.subject.replace(/^(re|aw|fw|fwd):\s*/i, ''),
    files: filesPhrase(input.files.length ? input.files : ['your quotation']),
    lines:
      input.reason === 'question'
        ? input.lines.join(' ')
        : input.lines.map((l) => `- ${l}`).join('\n'),
  }
  return { subject: fill(t.subject, vars), text: fill(t.body, vars) }
}

export interface AskOpenCopyOut {
  note: string
  problem: string | null
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function filesPhrase(files: readonly string[]): string {
  if (files.length <= 1) return files[0] ?? 'the attachment'
  return `${files.slice(0, -1).join(', ')} and ${files.at(-1)}`
}

/** S15: the supplier's message the quote came from, the lines to ask about, and the wording. */
async function gatherQuote(
  quoteId: string,
  reason: Exclude<AskReason, 'password_protected'>,
  sourceVersion: string
) {
  const q = await opsDb.supplierQuote.findUniqueOrThrow({
    where: { id: quoteId },
    select: {
      id: true,
      flags: true,
      sources: {
        where: { messageId: { not: null } },
        orderBy: { createdAt: 'asc' },
        take: 1,
        select: {
          message: {
            select: {
              id: true,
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
        orderBy: { createdAt: 'asc' },
        select: {
          offeredPartNo: true,
          offeredDescription: true,
          printedUnitPrice: true,
          unreadable: true,
        },
      },
    },
  })
  const m = q.sources[0]?.message
  if (!m) throw new Error('A manual capture has no thread to ask in')
  const template = await opsDb.emailTemplate.findUnique({ where: { key: TEMPLATE_FOR[reason] } })
  const file = ((q.flags as { file?: string | null } | null)?.file ?? null) as string | null
  // A board 143 question: the exception's id after "question:", its question in the resolution.
  const asked =
    reason === 'question'
      ? await opsDb.quoteException.findUnique({
          where: { id: sourceVersion.split(':')[1] ?? '' },
          select: { resolution: true },
        })
      : null
  const lines = (asked?.resolution ? [] : q.lines)
    .filter((l) => (reason === 'currency_unclear' ? !!l.printedUnitPrice : l.unreadable))
    .map((l, i) =>
      `Line ${i + 1}: ${l.offeredPartNo ?? l.offeredDescription ?? ''} ${l.printedUnitPrice ?? ''}`.trim()
    )
  const input: AskOpenCopyInput = {
    messageId: m.id,
    mailboxId: m.mailboxId,
    mailboxAddress: m.mailbox.address,
    threadId: m.threadId,
    rfcMessageId: m.rfcMessageId,
    referencesRfcIds: m.referencesRfcIds,
    fromAddress: m.fromAddress.toLowerCase(),
    fromName: m.fromName,
    subject: m.subject ?? '',
    files: file ? [file] : [],
    reason,
    quoteId: q.id,
    lines: asked?.resolution ? [asked.resolution.replace(/^Asked: /, '')] : lines,
    template: template ? { subject: template.subjectTemplate, body: template.bodyTemplate } : null,
  }
  return {
    input,
    versions: { quote: q.id, reason, ask: sourceVersion, thread: await threadVersion(m.threadId) },
  }
}

const definition: ActionDefinition<AskOpenCopyInput, AskOpenCopyOut> = {
  key: 'ask_open_copy',
  group: 'sourcing',
  aiPurpose: 'draft',
  external: true,
  // S07-T01: a send to a client on credit hold asks.
  guardrailContext: (request) => creditHoldContext(request),
  concurrencyGroup: 'mail',
  surface: 'review',

  estimate: () => ({ chars: 2_500, maxTokens: 400 }),

  async gather({ request }) {
    const reason = askReasonOf(request.subjectType, request.sourceVersion)
    if (reason !== 'password_protected')
      return gatherQuote(request.subjectId, reason, String(request.sourceVersion))
    const m = await opsDb.mailMessage.findUniqueOrThrow({
      where: { id: request.subjectId },
      select: {
        id: true,
        mailboxId: true,
        threadId: true,
        rfcMessageId: true,
        referencesRfcIds: true,
        fromAddress: true,
        fromName: true,
        subject: true,
        flags: true,
        mailbox: { select: { address: true } },
      },
    })
    const files = ((m.flags as StoredMailFlags | null) ?? {}).passwordProtected ?? []
    const input: AskOpenCopyInput = {
      messageId: m.id,
      mailboxId: m.mailboxId,
      mailboxAddress: m.mailbox.address,
      threadId: m.threadId,
      rfcMessageId: m.rfcMessageId,
      referencesRfcIds: m.referencesRfcIds,
      fromAddress: m.fromAddress.toLowerCase(),
      fromName: m.fromName,
      subject: m.subject ?? '',
      files,
      reason,
      quoteId: null,
      lines: [],
      template: null,
    }
    return {
      input,
      versions: { message: m.id, files: files.join('|'), thread: await threadVersion(m.threadId) },
    }
  },

  async currentVersions(request) {
    return (await this.gather({ request })).versions
  },

  async propose(input, ai) {
    if (input.reason !== 'password_protected')
      return {
        ok: true,
        out: {
          note: '',
          problem: input.template ? null : 'The wording is missing in Settings › Templates',
        },
        costUsd: '0.000000',
        model: null,
        promptVersion: null,
        callIds: [],
      }
    const res = await ai.call({
      route: 'draft',
      system: SYSTEM_PARTS,
      user: askOpenCopyUser({
        subject: input.subject,
        senderName: input.fromName,
        fileCount: input.files.length,
      }),
      zod: shortNoteSchema,
      maxTokens: 400,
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
    return {
      ok: true,
      out: { note: res.value.note.trim(), problem: null },
      costUsd: res.costUsd,
      model: res.model,
      promptVersion: PROMPT_VERSION,
      callIds: res.callIds,
    }
  },

  async verify(out, input) {
    if (input.reason !== 'password_protected')
      return {
        out,
        checks: [
          { label: 'Same thread and mailbox', status: 'pass' },
          { label: 'Wording from the template', status: out.problem ? 'fail' : 'pass' },
        ],
        confidence: out.problem ? 'unsure' : 'sure',
        ...(out.problem ? { unsure: [{ field: 'template', why: out.problem }] } : {}),
      }
    const c = checkNote(out.note, ['files'])
    return {
      out: { ...out, problem: c.ok ? null : (c.why ?? 'The note did not pass the checks') },
      checks: [
        { label: 'Same thread and mailbox', status: 'pass' },
        c.ok
          ? { label: 'No figures or links', status: 'pass' }
          : { label: 'No figures or links', status: 'fail', detail: c.why },
      ],
      confidence: c.ok ? 'sure' : 'unsure',
      ...(c.ok ? {} : { unsure: [{ field: 'note', why: c.why ?? 'Check the note' }] }),
    }
  },

  toProposal(v, input): ProposalDraft {
    if (input.reason !== 'password_protected') {
      const q = input.template
        ? quoteQueryText(input)
        : { subject: replySubject(input.subject), text: '' }
      return {
        headline:
          input.reason === 'currency_unclear'
            ? `Ask ${input.fromName ?? input.fromAddress} which currency the prices are in`
            : input.reason === 'question'
              ? `Ask ${input.fromName ?? input.fromAddress} about the quotation`
              : `Ask ${input.fromName ?? input.fromAddress} for a clearer copy`,
        reasons: [
          {
            text:
              input.reason === 'currency_unclear'
                ? 'No currency is printed for these prices; AED is likely but not assumed'
                : input.reason === 'question'
                  ? (input.lines[0] ?? 'A question on the quotation')
                  : 'Some values could not be read',
          },
        ],
        preview: {
          mailbox: input.mailboxAddress,
          to: [input.fromAddress],
          subject: q.subject,
          text: q.text,
        },
        checks: v.checks,
        confidence: v.confidence,
        unsureAbout: v.out.problem,
        onApproveText: `Sends from ${input.mailboxAddress} in the supplier's thread`,
      }
    }
    const files = filesPhrase(input.files)
    const body = fillNote(v.out.note, { files })
    return {
      headline: `Ask ${input.fromName ?? input.fromAddress} for an open copy of ${files}`,
      reasons: [{ text: `${files} is password-protected, so it could not be read` }],
      preview: {
        mailbox: input.mailboxAddress,
        to: [input.fromAddress],
        subject: replySubject(input.subject),
        text: body,
      },
      checks: v.checks,
      confidence: v.confidence,
      unsureAbout: v.out.problem,
      onApproveText: `Sends the reply from ${input.mailboxAddress} in this thread`,
      options: [
        { key: 'send', label: 'Send the reply', consequence: 'Queued with the 5-minute undo' },
        { key: 'skip', label: 'Not needed', consequence: 'Nothing is sent' },
      ],
    }
  },

  // External: on approval (S06) the send queue sends `outbound`; the effect itself records nothing.
  async effect() {
    return { note: 'Asked the sender for an open copy', undoable: false }
  },

  outbound(v, input): OutboundDraft | null {
    if (v.out.problem) return null
    if (input.reason !== 'password_protected') {
      const q = quoteQueryText(input)
      return {
        kind: 'supplier_query',
        mailboxId: input.mailboxId,
        to: [input.fromAddress],
        subject: q.subject.startsWith('RE:') ? q.subject : replySubject(input.subject),
        bodyHtml: q.text
          .split('\n\n')
          .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
          .join(''),
        bodyText: q.text,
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
    }
    const text = fillNote(v.out.note, { files: filesPhrase(input.files) })
    return {
      kind: 'other',
      mailboxId: input.mailboxId,
      to: [input.fromAddress],
      subject: replySubject(input.subject),
      bodyHtml: `<p>${escapeHtml(text)}</p>`,
      bodyText: text,
      threadId: input.threadId,
      ...(input.rfcMessageId
        ? {
            inReplyToRfcId: input.rfcMessageId,
            referencesRfcIds: replyReferences(input.referencesRfcIds, input.rfcMessageId),
          }
        : {}),
      subjectType: 'mail_message',
      subjectId: input.messageId,
    }
  },
}

registerAction(definition)
export default definition
