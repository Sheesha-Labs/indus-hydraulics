import 'server-only'
import { createHash } from 'node:crypto'
import { structuredCall, type StructuredResult } from '@indus/ops-ai'
import { splitQuoted } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { aiLedger } from '../assistant/ai-ledger'
import { assistantTransport } from '../assistant/model'
import {
  answerFromEnquirySchema,
  answerFromEnquiryUser,
  PROMPT_VERSION as ANSWER_PROMPT,
  SYSTEM_PARTS as ANSWER_SYSTEM,
  type AnswerFromEnquiryOut,
} from '../assistant/prompts/answer-from-enquiry.v1'
import {
  PROMPT_VERSION,
  supplierQuestionsSchema,
  supplierQuestionsUser,
  SYSTEM_PARTS,
  type SupplierQuestionsOut,
} from '../assistant/prompts/extract-supplier-questions.v1'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { resolveQuotes, saveEmailSpans } from '../mail/spans'
import { transitionRecipient } from './recipient-transition'
import { rfqEmailLines } from './rfq-lines'

/**
 * Questions from suppliers (S14-T05, board 64; ADR-12 verbatim quotes → spans, ADR-13):
 *
 *   recordSupplierQuestions  a reply in an RFQ thread classified supplier_question: Sonnet reads the questions with
 *                            their exact words; each quote resolved into the email (an unresolved one is never
 *                            recorded); the line found by our internal ref, the RFQ position or the part number;
 *                            the recipient → "Replied: question" and its reply-by paused (the date kept to resume from)
 *   routeSupplierQuestions   the enquiry's toggles: an answer the enquiry already holds (verbatim, checked) is
 *                            shared back; the rest wait for the client (one bundled relay) unless that toggle is off
 *
 * A question is never captured as a quote. No connection is held across a model call.
 */
export type QuestionsModel = (user: string) => Promise<StructuredResult<SupplierQuestionsOut>>
export type AnswerModel = (user: string) => Promise<StructuredResult<AnswerFromEnquiryOut>>

export interface QuestionRouting {
  answerFromEnquiry: boolean
  waitForClient: boolean
  shareWithAllOnLine: boolean
}

export function routingOf(v: unknown): QuestionRouting {
  const r = (v ?? {}) as Partial<QuestionRouting>
  return {
    answerFromEnquiry: r.answerFromEnquiry !== false,
    waitForClient: r.waitForClient !== false,
    shareWithAllOnLine: r.shareWithAllOnLine !== false,
  }
}

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')

export async function recordSupplierQuestions(
  messageId: string,
  deps: { model?: QuestionsModel; now?: Date } = {}
): Promise<{ recorded: string[]; unresolved: number; enquiryId: string | null; skipped?: string }> {
  const now = deps.now ?? new Date()
  const m = await opsDb.mailMessage.findUnique({
    where: { id: messageId },
    select: {
      id: true,
      direction: true,
      origin: true,
      subject: true,
      bodyText: true,
      bodyTextHash: true,
      thread: {
        select: {
          rfqRecipients: {
            take: 1,
            select: {
              id: true,
              status: true,
              replyBy: true,
              replyByPausedAt: true,
              rfq: { select: { id: true, enquiryId: true } },
            },
          },
        },
      },
    },
  })
  const r = m?.thread.rfqRecipients[0]
  if (!m || !r) return { recorded: [], unresolved: 0, enquiryId: null, skipped: 'not_rfq_thread' }
  if (m.direction !== 'inbound' || m.origin !== 'live')
    return { recorded: [], unresolved: 0, enquiryId: null, skipped: 'origin' }
  if (await opsDb.supplierQuestion.count({ where: { sourceMessageId: m.id } }))
    return { recorded: [], unresolved: 0, enquiryId: r.rfq.enquiryId, skipped: 'already' }
  const body = m.bodyText ?? ''
  const fresh = splitQuoted(body).fresh
  const lines = await rfqEmailLines(r.rfq.id)
  const user = supplierQuestionsUser({ subject: m.subject ?? '', text: fresh, lines })
  const res = deps.model
    ? await deps.model(user)
    : await structuredCall({
        route: 'extract',
        system: SYSTEM_PARTS,
        user,
        zod: supplierQuestionsSchema,
        maxTokens: 2_000,
        promptVersion: PROMPT_VERSION,
        enquiryId: r.rfq.enquiryId,
        actionId: null,
        ledger: aiLedger,
        transport: assistantTransport(),
      })
  if (!res.ok)
    return { recorded: [], unresolved: 0, enquiryId: r.rfq.enquiryId, skipped: res.reason }
  const found = res.value.questions
  const resolved = resolveQuotes(
    body,
    found.map((q) => q.quote)
  )
  const keep = found.filter((_, i) => resolved[i]!.resolved !== 'unresolved')
  if (!keep.length) return { recorded: [], unresolved: found.length, enquiryId: r.rfq.enquiryId }

  const lineOf = (ref: SupplierQuestionsOut['questions'][number]['lineRef']): string | null => {
    if (!ref) return null
    if (ref.kind === 'internal_ref')
      return lines.find((l) => l.internalRef === ref.value.trim())?.lineId ?? null
    if (ref.kind === 'line_no') {
      const n = Number(ref.value.replace(/\D/g, ''))
      return lines.find((l) => l.position === n)?.lineId ?? null
    }
    const v = norm(ref.value)
    return (
      lines.find((l) => l.partNo && norm(l.partNo) === v)?.lineId ??
      lines.find((l) => v.length >= 4 && norm(l.description).includes(v))?.lineId ??
      null
    )
  }

  const recorded: string[] = []
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'assistant' })
    const spans = await saveEmailSpans(
      m.id,
      m.bodyTextHash,
      body,
      keep.map((q) => q.quote),
      tx
    )
    for (const [i, q] of keep.entries()) {
      const row = await tx.supplierQuestion.create({
        data: {
          recipientId: r.id,
          lineId: lineOf(q.lineRef),
          sourceMessageId: m.id,
          question: q.text,
          status: 'received',
          quoteSpan: { spanId: spans[i]!.spanId, quote: q.quote } as Prisma.InputJsonValue,
        },
        select: { id: true },
      })
      recorded.push(row.id)
    }
    const canPause = ['sent', 'opened', 'auto_reply', 'no_reply'].includes(r.status)
    const pause =
      r.replyByPausedAt || !r.replyBy ? {} : { replyByPausedAt: now, replyByBeforePause: r.replyBy }
    if (canPause)
      await transitionRecipient(tx, r.id, 'replied_question', {
        actor: { kind: 'assistant' },
        data: { ...pause, repliedAt: now, nextChaseAt: null },
      })
    else if (Object.keys(pause).length)
      await writeTracked(
        tx,
        {
          actor: { kind: 'assistant' },
          enquiryId: r.rfq.enquiryId,
          subjectType: 'supplier_rfq_recipient',
          subjectId: r.id,
          changes: [
            { field: 'replyByPausedAt', before: null, after: now.toISOString(), kind: 'terms' },
          ],
          note: 'Reply-by paused: a question is open',
        },
        (t) => t.supplierRfqRecipient.update({ where: { id: r.id }, data: pause })
      )
  }, TX_OPTIONS)
  return { recorded, unresolved: found.length - keep.length, enquiryId: r.rfq.enquiryId }
}

/** What the enquiry holds about a line: its spec notes and the client's answers to earlier questions. */
async function storedFor(lineId: string): Promise<string> {
  const l = await opsDb.enquiryLine.findUnique({
    where: { id: lineId },
    select: {
      specNotes: true,
      clientQuestions: {
        where: { status: 'answered', answerText: { not: null } },
        select: { question: true, answerText: true },
      },
    },
  })
  if (!l) return ''
  return [
    ...(l.specNotes ? [`Spec notes: ${l.specNotes}`] : []),
    ...l.clientQuestions.map((q) => `Q: ${q.question}\nA: ${q.answerText}`),
  ].join('\n\n')
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()

export async function routeSupplierQuestions(
  enquiryId: string,
  deps: { answerModel?: AnswerModel } = {}
): Promise<{ answered: string[]; relay: boolean }> {
  const e = await opsDb.enquiry.findUniqueOrThrow({
    where: { id: enquiryId },
    select: { questionRouting: true },
  })
  const routing = routingOf(e.questionRouting)
  const open = await opsDb.supplierQuestion.findMany({
    where: { status: 'received', answerText: null, recipient: { rfq: { enquiryId } } },
    select: { id: true, question: true, lineId: true },
  })
  const answered: string[] = []
  if (routing.answerFromEnquiry)
    for (const q of open.filter((x) => x.lineId)) {
      const stored = await storedFor(q.lineId!)
      if (!stored) continue
      const user = answerFromEnquiryUser({ question: q.question, stored })
      const res = deps.answerModel
        ? await deps.answerModel(user)
        : await structuredCall({
            route: 'extract',
            system: ANSWER_SYSTEM,
            user,
            zod: answerFromEnquirySchema,
            maxTokens: 600,
            promptVersion: ANSWER_PROMPT,
            enquiryId,
            actionId: null,
            ledger: aiLedger,
            transport: assistantTransport(),
          })
      // The answer must be the stored words: a quote not found in them is no answer.
      if (!res.ok || !res.value.answerable || !res.value.quote.trim()) continue
      if (!squash(stored).includes(squash(res.value.quote))) continue
      await opsDb.supplierQuestion.update({
        where: { id: q.id },
        data: { answerText: res.value.quote.trim(), answerSource: 'enquiry', status: 'answered' },
      })
      answered.push(q.id)
    }
  const left = open.length - answered.length
  return { answered, relay: routing.waitForClient && left > 0 }
}

/** The idempotency version of a bundle: the sorted ids it covers. */
export function bundleVersion(prefix: string, ids: readonly string[]): string {
  return `${prefix}:${createHash('sha256')
    .update([...ids].sort().join(','))
    .digest('hex')
    .slice(0, 24)}`
}

/** Board 64 routing toggles, saved only if the person saw the current value (a concurrent change refuses). */
export async function setQuestionRouting(input: {
  enquiryId: string
  expected: QuestionRouting
  next: QuestionRouting
  userId: string
}): Promise<QuestionRouting> {
  return opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: input.userId })
    const e = await tx.enquiry.findUniqueOrThrow({
      where: { id: input.enquiryId },
      select: { questionRouting: true },
    })
    const cur = routingOf(e.questionRouting)
    if (JSON.stringify(cur) !== JSON.stringify(routingOf(input.expected)))
      throw new SafeError('Someone changed these settings meanwhile; look again.')
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: input.userId },
        enquiryId: input.enquiryId,
        subjectType: 'enquiry',
        subjectId: input.enquiryId,
        changes: [
          {
            field: 'questionRouting',
            before: cur as never,
            after: input.next as never,
            kind: 'settings',
          },
        ],
      },
      (t) =>
        t.enquiry.update({
          where: { id: input.enquiryId },
          data: { questionRouting: input.next as unknown as Prisma.InputJsonValue },
        })
    )
    return input.next
  }, TX_OPTIONS)
}

/** "Answer from Indus" (board 64): the person's answer, then the share back (#15) asks in Review. */
export async function answerAsIndus(input: {
  questionId: string
  enquiryId: string
  text: string
  userId: string
}): Promise<{ sourceVersion: string }> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: input.userId })
    const q = await tx.supplierQuestion.findFirst({
      where: { id: input.questionId, recipient: { rfq: { enquiryId: input.enquiryId } } },
      select: { id: true, status: true, answerText: true },
    })
    if (!q) throw new SafeError('That question is not on this enquiry.')
    if (q.status === 'shared_back') throw new SafeError('This answer was already shared.')
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: input.userId },
        enquiryId: input.enquiryId,
        subjectType: 'enquiry',
        subjectId: input.enquiryId,
        changes: [
          {
            field: 'supplierQuestion.answer',
            before: q.answerText,
            after: input.text,
            kind: 'decision',
          },
        ],
        note: 'Answered by Indus',
      },
      (t) =>
        t.supplierQuestion.update({
          where: { id: q.id },
          data: { answerText: input.text, answerSource: 'indus', status: 'answered' },
        })
    )
  }, TX_OPTIONS)
  return { sourceVersion: bundleVersion('share', [input.questionId]) }
}

/** The open questions a relay bundles now, for its idempotency version. */
export async function openQuestionIds(enquiryId: string): Promise<string[]> {
  const rows = await opsDb.supplierQuestion.findMany({
    where: { status: 'received', answerText: null, recipient: { rfq: { enquiryId } } },
    select: { id: true },
  })
  return rows.map((r) => r.id)
}
