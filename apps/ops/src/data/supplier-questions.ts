import 'server-only'
import { opsDb } from '@indus/ops-db'
import { formatDate } from '@indus/ops-ui/format'
import { routingOf, type QuestionRouting } from '../server/sourcing/supplier-questions'

/**
 * Board 64 · questions from suppliers (S14-T05), the supplier side of the Questions tab. One read of the enquiry's
 * supplier questions with their supplier, line, source message, relay and share, plus the lines' other suppliers:
 *
 *   rows     "{code} · {supplier} · line #n", the question, and where it stands (New, With client · n days,
 *            Answered, Shared with n, Answered by Indus)
 *   thread   the selected question's story: asked (verbatim), relayed to the client with names removed (the email),
 *            the client's answer, shared back as the same text
 *   effect   the line's spec with the answer, each supplier's quote state, reply-by moves, and how the answer
 *            prints under the line on the client quotation
 */
export type QuestionChipTone = 'acc' | 'warn' | 'ok' | 'n'

export interface SupplierQuestionRow {
  id: string
  code: string
  supplier: string
  lineNo: number | null
  question: string
  chip: { label: string; tone: QuestionChipTone }
}

export interface ThreadEvent {
  key: string
  date: string
  title: string
  sub: string | null
  quote: string | null
  email: { to: string; body: string } | null
}

export interface SupplierQuestionsView {
  enquiryId: string
  enquiryRef: string
  open: number
  banner: string | null
  rows: SupplierQuestionRow[]
  selectedId: string | null
  line: { title: string; sub: string } | null
  events: ThreadEvent[]
  effect: {
    spec: string | null
    quotes: Array<{ supplier: string; state: string; tone: QuestionChipTone }>
    staleNote: string | null
    replyBys: Array<{ label: string; value: string }>
    print: { line: string; answer: string } | null
  } | null
  routing: QuestionRouting
}

const code = (name: string) => name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase()
const day = (d: Date) => formatDate(d)
const days = (from: Date, now: Date) => Math.max(1, Math.round((now.getTime() - from.getTime()) / 86_400_000))

export async function getSupplierQuestions(
  enquiryRef: string,
  questionId: string | null,
  now = new Date()
): Promise<SupplierQuestionsView | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref: enquiryRef },
    select: {
      id: true,
      ref: true,
      questionRouting: true,
      rfqs: {
        select: {
          ref: true,
          lines: { select: { lineId: true } },
          recipients: {
            where: { removedAt: null },
            select: {
              id: true,
              status: true,
              replyBy: true,
              replyByBeforePause: true,
              replyByPausedAt: true,
              supplier: { select: { name: true } },
              quotes: { select: { lines: { where: { unitPrice: { not: null } }, select: { enquiryLineId: true, staleReason: true } } } },
              questions: {
                orderBy: { createdAt: 'asc' },
                select: {
                  id: true,
                  question: true,
                  status: true,
                  answerText: true,
                  answerSource: true,
                  answerSharedAt: true,
                  quoteSpan: true,
                  requoteRequested: true,
                  relayActionId: true,
                  shareActionId: true,
                  createdAt: true,
                  line: { select: { id: true, no: true, description: true, qty: true, uom: true, specNotes: true } },
                  sourceMessage: { select: { fromName: true, sentAt: true } },
                  clientQuestion: {
                    select: { answeredAt: true, answerText: true, printOnQuotation: true, answerMessageId: true },
                  },
                },
              },
            },
          },
        },
      },
    },
  })
  if (!e) return null
  const recips = e.rfqs.flatMap((q) => q.recipients.map((r) => ({ ...r, rfqRef: q.ref, lineIds: q.lines.map((l) => l.lineId) })))
  const all = recips.flatMap((r) => r.questions.map((q) => ({ ...q, r })))
  all.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
  const actionIds = all.flatMap((q) => [q.relayActionId, q.shareActionId]).filter((x): x is string => !!x)
  const [outbound, answerMsgs] = await Promise.all([
    actionIds.length
      ? opsDb.outboundEmail.findMany({
          where: { actionId: { in: actionIds } },
          select: {
            actionId: true,
            kind: true,
            toAddresses: true,
            bodyText: true,
            sentAt: true,
            createdAt: true,
            subjectId: true,
            action: { select: { decidedBy: { select: { name: true } } } },
          },
        })
      : [],
    opsDb.mailMessage.findMany({
      where: { id: { in: all.map((q) => q.clientQuestion?.answerMessageId).filter((x): x is string => !!x) } },
      select: { id: true, fromName: true },
    }),
  ])
  const sharedCount = (q: (typeof all)[number]) =>
    q.shareActionId ? outbound.filter((o) => o.actionId === q.shareActionId).length : 0
  const chipOf = (q: (typeof all)[number]): SupplierQuestionRow['chip'] => {
    if (q.status === 'shared_back')
      return q.answerSource === 'indus'
        ? { label: 'Answered by Indus', tone: 'ok' }
        : { label: `Shared with ${sharedCount(q) || 1}`, tone: 'ok' }
    if (q.status === 'relayed') return { label: `With client · ${days(q.createdAt, now)} day${days(q.createdAt, now) === 1 ? '' : 's'}`, tone: 'warn' }
    if (q.status === 'answered') return { label: q.answerSource === 'indus' ? 'Answered by Indus' : 'Answered', tone: 'ok' }
    if (q.status === 'dismissed') return { label: 'Dismissed', tone: 'n' }
    return { label: 'New', tone: 'acc' }
  }
  const rows: SupplierQuestionRow[] = all.map((q) => ({
    id: q.id,
    code: code(q.r.supplier.name),
    supplier: q.r.supplier.name,
    lineNo: q.line?.no ?? null,
    question: q.question,
    chip: chipOf(q),
  }))
  const open = all.filter((q) => ['received', 'bundled', 'relayed'].includes(q.status)).length
  const sel = all.find((q) => q.id === questionId) ?? all.find((q) => q.status === 'received') ?? all[0] ?? null

  const relayedN = all.filter((q) => q.status !== 'received').length
  const sharedN = all.filter((q) => q.status === 'shared_back').length
  const banner = all.length
    ? `relayed ${relayedN} supplier question${relayedN === 1 ? '' : 's'} with names removed; ${sharedN} client answer${sharedN === 1 ? '' : 's'} shared`
    : null

  let line: SupplierQuestionsView['line'] = null
  const events: ThreadEvent[] = []
  let effect: SupplierQuestionsView['effect'] = null
  if (sel) {
    const onLine = sel.line ? recips.filter((r) => r.lineIds.includes(sel.line!.id)) : [sel.r]
    const quotedBy = onLine.filter((r) => r.quotes.some((x) => x.lines.some((l) => l.enquiryLineId === sel.line?.id)))
    if (sel.line)
      line = {
        title: `Line #${sel.line.no} · ${sel.line.description}`,
        sub: `${Number(sel.line.qty.toString())} ${sel.line.uom.toUpperCase()}${quotedBy.length ? ` · quoted by ${quotedBy.map((r) => r.supplier.name).join(' and ')}` : ''}`,
      }
    const asked = sel.sourceMessage.sentAt
    events.push({
      key: 'asked',
      date: day(asked),
      title: `${sel.r.supplier.name} asked${sel.sourceMessage.fromName ? ` · ${sel.sourceMessage.fromName}` : ''}`,
      sub: `Reply to ${sel.r.rfqRef}`,
      quote: (sel.quoteSpan as { quote?: string } | null)?.quote ?? sel.question,
      email: null,
    })
    const relay = outbound.find((o) => o.actionId === sel.relayActionId && o.kind === 'supplier_question_relay')
    if (relay)
      events.push({
        key: 'relayed',
        date: day(relay.sentAt ?? relay.createdAt),
        title: `Relayed to the client${relay.action?.decidedBy ? ` · ${relay.action.decidedBy.name}` : ''}`,
        sub: 'Supplier name and reference removed',
        quote: null,
        email: { to: relay.toAddresses.join(', '), body: relay.bodyText ?? '' },
      })
    if (sel.answerText && sel.answerSource === 'client' && sel.clientQuestion?.answeredAt) {
      const from = answerMsgs.find((m) => m.id === sel.clientQuestion?.answerMessageId)?.fromName
      events.push({
        key: 'answered',
        date: day(sel.clientQuestion.answeredAt),
        title: `Client answered${from ? ` · ${from}` : ''}`,
        sub: null,
        quote: sel.answerText,
        email: null,
      })
    } else if (sel.answerText)
      events.push({
        key: 'answered',
        date: day(sel.answerSharedAt ?? sel.createdAt),
        title: sel.answerSource === 'indus' ? 'Answered by Indus' : 'Answered from the enquiry',
        sub: null,
        quote: sel.answerText,
        email: null,
      })
    if (sel.answerSharedAt) {
      const to = outbound.filter((o) => o.actionId === sel.shareActionId)
      const names = recips.filter((r) => to.some((o) => o.subjectId === r.id)).map((r) => r.supplier.name)
      events.push({
        key: 'shared',
        date: day(sel.answerSharedAt),
        title: `Shared with ${names.length === 2 ? 'both suppliers' : `${names.length} supplier${names.length === 1 ? '' : 's'}`}${sel.line ? ` on line #${sel.line.no}` : ''}`,
        sub: `${names.join(' · ')}, as the same text, so their prices stay comparable`,
        quote: null,
        email: null,
      })
    }
    const stale = onLine.filter((r) =>
      r.quotes.some((x) => x.lines.some((l) => l.enquiryLineId === sel.line?.id && l.staleReason))
    )
    effect = {
      spec: sel.answerText ? `+ ${sel.answerText.replace(/^“|”$/g, '')}` : null,
      quotes: onLine.map((r) => {
        const quoted = quotedBy.includes(r)
        const asked = stale.includes(r) || (quoted && sel.requoteRequested)
        return {
          supplier: r.supplier.name,
          state: asked ? 'Asked to revise' : quoted ? 'Quoted' : 'Not yet received',
          tone: asked ? ('warn' as const) : quoted ? ('ok' as const) : ('n' as const),
        }
      }),
      staleNote: stale.length
        ? `${stale.map((r) => r.supplier.name).join(' and ')} had already quoted without the answer. ${stale.length === 1 ? 'Its' : 'Their'} price on line #${sel.line?.no ?? ''} is flagged in Compare quotes until ${stale.length === 1 ? 'it re-quotes' : 'they re-quote'}.`
        : null,
      replyBys: onLine
        .filter((r) => r.replyBy)
        .map((r) => ({
          label: r.supplier.name,
          value: r.replyByPausedAt
            ? 'Paused · question open'
            : r.replyByBeforePause && r.replyByBeforePause.getTime() !== r.replyBy!.getTime()
              ? `${day(r.replyByBeforePause)} → ${day(r.replyBy!)}`
              : day(r.replyBy!),
        })),
      print:
        sel.line && sel.answerText
          ? { line: `#${sel.line.no} ${sel.line.description}`, answer: sel.answerText }
          : null,
    }
  }
  return {
    enquiryId: e.id,
    enquiryRef: e.ref,
    open,
    banner,
    rows,
    selectedId: sel?.id ?? null,
    line,
    events,
    effect,
    routing: routingOf(e.questionRouting),
  }
}
