import 'server-only'
import {
  buildAnswerBlock,
  buildFollowUpEmail,
  dateKey,
  DEFAULT_COUNTRY_WEEKENDS,
  localTimeLabel,
  recipientsForLine,
  resumeReplyBy,
  salutation,
  textBlock,
  tzForCountry,
  wallTime,
  type RecipientStatus,
  type RfqMessagesPreview,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { writeTracked } from '../assistant/write-tracked'
import type { ModelCall } from '../identity/check'
import { holidaysFor } from '../mail-send/slot'
import { getSettings } from '../settings/get'
import { followUpRows, writeFollowUpDrafts } from './followups'
import { rfqEmailLines } from './rfq-lines'
import { bundleVersion, routingOf } from './supplier-questions'

/**
 * The client's answer back to the suppliers (S14-T06, #15; ADR-13 forward check):
 *
 *   linkClientAnswers  S09's match_client_answers answered a client question that relayed supplier questions: those
 *                      supplier questions take the client's words (verbatim) and become answered
 *   prepareShare       one email per supplier on each answered line (every active supplier on it, or only the askers
 *                      when the routing says so), from purchase@ in their own thread; the SAME answer block in each;
 *                      a re-quote request to a supplier that already priced the line; each identifier-checked
 *   sharePreview       the card's preview
 *   applyAnswerEffects once an email has left: the questions shared back, the asker's reply-by resumed by rule, the
 *                      line's spec notes appended, earlier prices on the line flagged until re-quoted, and the client
 *                      question marked to print under the line on the quotation
 */
export const shareKey = (version: string) => `share:${version}`

export async function linkClientAnswers(
  tx: Prisma.TransactionClient,
  input: {
    enquiryId: string
    answers: Array<{ clientQuestionId: string; answerText: string }>
    actionId: string
  }
): Promise<string[]> {
  const ids: string[] = []
  for (const a of input.answers) {
    const rows = await tx.supplierQuestion.findMany({
      where: {
        clientQuestionId: a.clientQuestionId,
        status: { in: ['relayed', 'bundled', 'received'] },
      },
      select: { id: true },
    })
    for (const r of rows) {
      await writeTracked(
        tx,
        {
          actor: { kind: 'assistant' },
          actionId: input.actionId,
          enquiryId: input.enquiryId,
          subjectType: 'enquiry',
          subjectId: input.enquiryId,
          changes: [
            {
              field: 'supplierQuestion.answer',
              before: null,
              after: a.answerText,
              kind: 'decision',
            },
          ],
          note: 'Client answered a supplier question',
        },
        (t) =>
          t.supplierQuestion.update({
            where: { id: r.id },
            data: { answerText: a.answerText, answerSource: 'client', status: 'answered' },
          })
      )
      ids.push(r.id)
    }
  }
  return ids
}

interface ShareRecipientRow {
  recipientId: string
  lineIds: string[]
  askedQuestionIds: string[]
  quotedLineIds: string[]
}

async function shareScope(enquiryId: string, questionIds: readonly string[]) {
  const [e, questions] = await Promise.all([
    opsDb.enquiry.findUniqueOrThrow({
      where: { id: enquiryId },
      select: { questionRouting: true },
    }),
    opsDb.supplierQuestion.findMany({
      where: { id: { in: [...questionIds] }, status: 'answered', answerText: { not: null } },
      select: {
        id: true,
        lineId: true,
        answerText: true,
        recipientId: true,
        recipient: { select: { rfqId: true } },
      },
    }),
  ])
  const routing = routingOf(e.questionRouting)
  const rfqIds = [...new Set(questions.map((q) => q.recipient.rfqId))]
  const rfqs = await opsDb.supplierRfq.findMany({
    where: { id: { in: rfqIds } },
    select: {
      id: true,
      ref: true,
      lines: { where: { droppedAt: null }, select: { lineId: true } },
      recipients: {
        select: {
          id: true,
          status: true,
          removedAt: true,
          quotes: {
            select: {
              lines: { where: { unitPrice: { not: null } }, select: { enquiryLineId: true } },
            },
          },
        },
      },
    },
  })
  const all = rfqs.flatMap((q) =>
    q.recipients.map((r) => ({
      recipientId: r.id,
      rfqId: q.id,
      status: r.status as RecipientStatus,
      removed: !!r.removedAt,
      lineIds: q.lines.map((l) => l.lineId),
      quotedLineIds: r.quotes.flatMap((x) =>
        x.lines.map((l) => l.enquiryLineId).filter((v): v is string => !!v)
      ),
    }))
  )
  const by = new Map<string, ShareRecipientRow>()
  for (const q of questions) {
    const ids = q.lineId
      ? recipientsForLine(all, q.lineId, routing.shareWithAllOnLine, [q.recipientId])
      : [q.recipientId]
    for (const id of ids) {
      const row = by.get(id) ?? {
        recipientId: id,
        lineIds: [],
        askedQuestionIds: [],
        quotedLineIds: all.find((x) => x.recipientId === id)?.quotedLineIds ?? [],
      }
      if (q.lineId && !row.lineIds.includes(q.lineId)) row.lineIds.push(q.lineId)
      row.askedQuestionIds.push(q.id)
      by.set(id, row)
    }
  }
  return { questions, rfqs, recipients: [...by.values()] }
}

/** Drafts the share of these answered questions (and checks each), under share:<version>. */
export async function prepareShare(
  enquiryId: string,
  questionIds: readonly string[],
  deps: { model?: ModelCall; now?: Date } = {}
): Promise<{ version: string; drafts: number }> {
  const version = bundleVersion('share', questionIds).replace(/^share:/, '')
  const { questions, rfqs, recipients } = await shareScope(enquiryId, questionIds)
  if (!questions.length) throw new SafeError('No answered question to share.')
  const template = await opsDb.emailTemplate.findUnique({ where: { key: 'client_answer_share' } })
  if (!template)
    throw new SafeError('The answer-share wording is missing; add it in Settings › Templates.')
  const items = []
  for (const r of recipients) {
    const rfqId = rfqs.find((q) => q.recipients.some((x) => x.id === r.recipientId))!.id
    const lines = await rfqEmailLines(rfqId)
    const answerLines = questions
      .filter((q) => q.lineId && r.lineIds.includes(q.lineId))
      .map((q) => {
        const l = lines.find((x) => x.lineId === q.lineId)!
        return { position: l.position, description: l.description, answerText: q.answerText! }
      })
    const general = questions.filter((q) => !q.lineId && r.askedQuestionIds.includes(q.id))
    const block = [buildAnswerBlock(answerLines), ...general.map((q) => q.answerText!.trim())]
      .filter(Boolean)
      .join('\n')
    const requote = r.lineIds
      .filter((id) => r.quotedLineIds.includes(id))
      .map((id) => lines.find((l) => l.lineId === id)?.position)
      .filter((n): n is number => !!n)
    const rec = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
      where: { id: r.recipientId },
      select: {
        rfq: { select: { ref: true } },
        contact: { select: { salutation: true, firstName: true, name: true } },
      },
    })
    const original = await opsDb.outboundEmail.findFirst({
      where: {
        subjectType: 'supplier_rfq_recipient',
        subjectId: r.recipientId,
        kind: 'supplier_rfq',
        status: 'sent',
      },
      select: { subject: true },
    })
    const email = buildFollowUpEmail({
      subjectTemplate: template.subjectTemplate,
      bodyTemplate: template.bodyTemplate,
      originalSubject: original?.subject ?? null,
      values: {
        salutation: salutation(rec.contact),
        rfq_ref: rec.rfq.ref,
        requote_line: requote.length
          ? `As you have already quoted line ${requote.join(', ')}, please send your revised price for it.`
          : '',
      },
      tables: { answer_block: textBlock(block) },
      optional: ['requote_line'],
    })
    if (email.missing.length)
      throw new SafeError(`The answer-share wording is missing ${email.missing.join(', ')}.`)
    items.push({
      recipientId: r.recipientId,
      subject: email.subject,
      bodyText: email.bodyText,
      bodyHtml: email.bodyHtml,
    })
  }
  const drafts = await writeFollowUpDrafts({
    kind: 'client_answer_share',
    key: shareKey(version),
    items,
    actor: { kind: 'assistant' },
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.model ? { model: deps.model } : {}),
  })
  return { version, drafts: drafts.filter((d) => d.outboundId).length }
}

export async function sharePreview(
  enquiryId: string,
  version: string,
  questionIds: readonly string[]
): Promise<RfqMessagesPreview> {
  const [{ questions, recipients }, e] = await Promise.all([
    shareScope(enquiryId, questionIds),
    opsDb.enquiry.findUniqueOrThrow({ where: { id: enquiryId }, select: { id: true, ref: true } }),
  ])
  const drafts = await opsDb.outboundEmail.findMany({
    where: {
      kind: 'client_answer_share',
      status: 'draft',
      idempotencyKey: { startsWith: `${shareKey(version)}:` },
    },
    select: { id: true },
  })
  const rows0 = await followUpRows(drafts.map((d) => d.id))
  const undo = (await getSettings(['undo'] as const))[0].sendWindowMinutes
  const recs = await opsDb.supplierRfqRecipient.findMany({
    where: { id: { in: recipients.map((r) => r.recipientId) } },
    select: {
      id: true,
      threadId: true,
      supplierTimezone: true,
      rfq: { select: { ref: true } },
      supplier: { select: { id: true, name: true, country: true } },
    },
  })
  const lineNos = await opsDb.enquiryLine.findMany({
    where: { id: { in: questions.map((q) => q.lineId).filter((x): x is string => !!x) } },
    select: { id: true, no: true },
  })
  const no = (id: string) => lineNos.find((l) => l.id === id)?.no
  const first = rows0[0]
  return {
    variant: 'share',
    rfqId: null,
    rfqRef: [...new Set(recs.map((r) => r.rfq.ref))].join(', ') || null,
    enquiryId: e.id,
    enquiryRef: e.ref,
    groupName: null,
    n: null,
    rows: recipients.map((r) => {
      const rec = recs.find((x) => x.id === r.recipientId)!
      const d = rows0.find((x) => x.recipientId === r.recipientId) ?? null
      const lineText = r.lineIds.map(no).filter(Boolean).join(', ')
      return {
        recipientId: r.recipientId,
        outboundId: d?.outboundId ?? null,
        supplierId: rec.supplier.id,
        supplier: rec.supplier.name,
        to: d?.to ?? '',
        sendLabel: localTimeLabel(
          new Date(Date.now() + undo * 60_000),
          rec.supplierTimezone ?? tzForCountry(rec.supplier.country)
        ),
        passed: d?.passed ?? false,
        reason: d
          ? d.passed
            ? null
            : 'The identifier check has not passed: the answer may name the client'
          : 'No draft yet',
        note: r.lineIds.some((id) => r.quotedLineIds.includes(id))
          ? `Quoted line ${lineText} · asked to revise`
          : r.askedQuestionIds.length && lineText
            ? `Line ${lineText}`
            : 'Asked',
        deferredUntil: null,
        threadId: rec.threadId,
      }
    }),
    sample: first
      ? {
          from: first.mailbox ?? '',
          to: first.to,
          cc: first.cc,
          subject: first.subject,
          body: first.bodyText,
        }
      : null,
    undoMinutes: undo,
    allPassed: rows0.length > 0 && rows0.every((r) => r.passed),
    cause: null,
    untouched: [],
    effect: [
      'Reply-by resumes for the suppliers who asked',
      'The answer is added to the line’s spec and prints under the line on the quotation',
      'Earlier prices on the line are flagged until re-quoted',
    ],
    answer: questions.map((q) => q.answerText).join('\n'),
    escalation: null,
  }
}

/**
 * After a share email left one recipient: their questions are shared back; when they asked, their reply-by resumes by
 * rule and they are Sent again; the line-level effects run once per question (spec notes, stale earlier prices,
 * the client question prints on the quotation).
 */
export async function applyAnswerEffects(
  tx: Prisma.TransactionClient,
  input: { recipientId: string; questionIds: readonly string[]; sentAt: Date; actionId: string }
): Promise<void> {
  const r = await tx.supplierRfqRecipient.findUniqueOrThrow({
    where: { id: input.recipientId },
    select: {
      id: true,
      status: true,
      replyByBeforePause: true,
      replyByPausedAt: true,
      supplierTimezone: true,
      supplier: { select: { country: true } },
      rfq: { select: { enquiryId: true } },
    },
  })
  const questions = await tx.supplierQuestion.findMany({
    where: { id: { in: [...input.questionIds] } },
    select: {
      id: true,
      recipientId: true,
      status: true,
      lineId: true,
      answerText: true,
      createdAt: true,
      clientQuestionId: true,
    },
  })
  // Line-level effects, once per question (the first share email to leave does them).
  for (const q of questions.filter((x) => x.status !== 'shared_back')) {
    await writeTracked(
      tx,
      {
        actor: { kind: 'system' },
        actionId: input.actionId,
        enquiryId: r.rfq.enquiryId,
        subjectType: 'enquiry',
        subjectId: r.rfq.enquiryId,
        changes: [
          {
            field: 'supplierQuestion.status',
            before: q.status,
            after: 'shared_back',
            kind: 'status',
          },
        ],
        note: 'Answer shared with the suppliers on the line',
      },
      async (t) => {
        await t.supplierQuestion.update({
          where: { id: q.id },
          data: {
            status: 'shared_back',
            answerSharedAt: input.sentAt,
            shareActionId: input.actionId,
          },
        })
        if (q.lineId && q.answerText) {
          const line = await t.enquiryLine.findUniqueOrThrow({
            where: { id: q.lineId },
            select: { specNotes: true },
          })
          const add = q.answerText.trim()
          if (!(line.specNotes ?? '').includes(add))
            await t.enquiryLine.update({
              where: { id: q.lineId },
              data: {
                specNotes: line.specNotes ? `${line.specNotes}\n${add}` : add,
                version: { increment: 1 },
              },
            })
          // Prices captured before the answer no longer compare: flagged until the supplier re-quotes.
          const stale = await t.supplierQuoteLine.updateMany({
            where: {
              enquiryLineId: q.lineId,
              unitPrice: { not: null },
              createdAt: { lt: input.sentAt },
            },
            data: { staleReason: 'spec_changed_awaiting_requote' },
          })
          if (stale.count)
            await t.supplierQuestion.updateMany({
              where: { id: q.id },
              data: { requoteRequested: true },
            })
        }
        if (q.clientQuestionId)
          await t.clientQuestion.update({
            where: { id: q.clientQuestionId },
            data: { printOnQuotation: true },
          })
      }
    )
  }
  // The asker: reply-by resumes by rule and they are Sent again.
  if (questions.some((q) => q.recipientId === r.id) && r.replyByPausedAt && r.replyByBeforePause) {
    const country = r.supplier.country?.toUpperCase() ?? 'AE'
    const tz = r.supplierTimezone ?? tzForCountry(country)
    // Read through the settling transaction: no second connection while it is open.
    const rows = await tx.settingsEntry.findMany({
      where: { key: { in: ['calendar.country_weekends', 'rfq.reply_by_resume'] } },
      select: { key: true, value: true },
    })
    const weekends = (rows.find((x) => x.key === 'calendar.country_weekends')?.value ?? null) as
      typeof DEFAULT_COUNTRY_WEEKENDS | null
    const min = (
      rows.find((x) => x.key === 'rfq.reply_by_resume')?.value as { minWorkingDays?: number } | null
    )?.minWorkingDays
    const resume = { minWorkingDays: typeof min === 'number' ? min : 2 }
    const holidays = await holidaysFor([country], input.sentAt, 60, tx)
    const next = resumeReplyBy({
      replyByBeforePause: r.replyByBeforePause.toISOString().slice(0, 10),
      pausedOn: dateKey(wallTime(r.replyByPausedAt, tz)),
      sharedOn: dateKey(wallTime(input.sentAt, tz)),
      country,
      holidays,
      weekends: weekends ?? DEFAULT_COUNTRY_WEEKENDS,
      minWorkingDays: resume.minWorkingDays,
    })
    const data = {
      replyBy: new Date(`${next}T00:00:00Z`),
      replyByPausedAt: null,
      nextChaseAt: null,
    }
    if (r.status === 'replied_question') {
      const { transitionRecipient } = await import('./recipient-transition')
      await transitionRecipient(tx, r.id, 'sent', {
        actor: { kind: 'system' },
        actionId: input.actionId,
        data,
      })
    } else
      await writeTracked(
        tx,
        {
          actor: { kind: 'system' },
          actionId: input.actionId,
          enquiryId: r.rfq.enquiryId,
          subjectType: 'supplier_rfq_recipient',
          subjectId: r.id,
          changes: [
            {
              field: 'replyBy',
              before: r.replyByBeforePause.toISOString().slice(0, 10),
              after: next,
              kind: 'terms',
            },
          ],
          note: 'Reply-by resumed after the answer was shared',
        },
        (t) => t.supplierRfqRecipient.update({ where: { id: r.id }, data })
      )
  }
}

/** Every answered supplier question on the enquiry not yet shared: what one share card covers. */
export async function answeredQuestionIds(enquiryId: string): Promise<string[]> {
  const rows = await opsDb.supplierQuestion.findMany({
    where: { status: 'answered', answerText: { not: null }, recipient: { rfq: { enquiryId } } },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  })
  return rows.map((r) => r.id)
}
