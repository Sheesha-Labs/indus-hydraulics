import 'server-only'
import { RECIPIENT_STATUS_WORD, type RecipientStatusValue } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { EMPTY, formatDate, formatTime } from '@indus/ops-ui/format'
import type { StatusWord } from '@indus/ops-ui/status'
import { z } from 'zod'
import { getSetting } from '../server/settings/get'

/**
 * Board 137 · the RFQs tab (S12-T07): every supplier on every RFQ of the enquiry, with its status (the recipient
 * machine's word), lines quoted of the RFQ's lines, reply-by, chasers and the last thing that happened, and the
 * filter counts. One read (the RFQs with their recipients, each recipient's last inbound message, newest quote and
 * open question); rows and counts are built here.
 *
 * Counts (decision, S12-T07): All = every row. Needs you = bounced, replied: question, waiting approval, or a
 * chase escalated to a person. Waiting = scheduled, sent, opened, auto-reply, no reply, and an RFQ still waiting
 * for research (no supplier yet; board 137 counts it, "Waiting 5"). Quoted = quoted and partial quote.
 * Withdrawn rows stay on the list, marked "not counted", and are in no count but All.
 */
export const TRACKER_FILTERS = ['all', 'needs-you', 'waiting', 'quoted'] as const
export type TrackerFilter = (typeof TRACKER_FILTERS)[number]
export const trackerFilterSchema = z.enum(TRACKER_FILTERS).catch('all')

export type TrackerBucket = 'needs-you' | 'waiting' | 'quoted' | null

export interface TrackerRow {
  key: string
  /** Set on the first row of each RFQ: "IH-RFQ-2611-P04 · Bearings". */
  groupLabel: string | null
  rfqRef: string
  supplier: string | null
  /** The recipient machine's status, or null for an RFQ with no supplier yet (shown as Draft). */
  status: RecipientStatusValue | null
  word: StatusWord<'recipient'>
  /** "Auto-reply · until 18 Nov" when an out-of-office date is known. */
  chipLabel: string
  lines: string
  replyBy: string
  chasers: string
  lastMessage: string
  threadId: string | null
  notCounted: boolean
  bucket: TrackerBucket
}

export interface RfqTracker {
  enquiryId: string
  enquiryRef: string
  filter: TrackerFilter
  counts: Record<TrackerFilter, number>
  rows: TrackerRow[]
  /** Every row before filtering (the filter only hides). */
  total: number
  /** rfq.opened_tracking (default off): board 137 says so and links to Mailboxes › Sending rules. */
  openedTracking: boolean
}

const NEEDS_YOU: ReadonlySet<RecipientStatusValue> = new Set(['bounced', 'replied_question', 'awaiting_approval'])
const WAITING: ReadonlySet<RecipientStatusValue> = new Set(['scheduled', 'sent', 'opened', 'auto_reply', 'no_reply'])
const QUOTED: ReadonlySet<RecipientStatusValue> = new Set(['quoted', 'partial_quote'])

export function bucketOf(status: RecipientStatusValue | null, escalated: boolean): TrackerBucket {
  if (status === null) return 'waiting'
  if (status === 'withdrawn') return null
  if (escalated || NEEDS_YOU.has(status)) return 'needs-you'
  if (QUOTED.has(status)) return 'quoted'
  if (WAITING.has(status)) return 'waiting'
  return null
}

interface LastInbound {
  fromName: string | null
  fromAddress: string
  subject: string | null
  snippet: string | null
  summaryEn: string | null
  sentAt: Date
  outOfOfficeUntil: Date | null
}

/** What the Last message column says for one recipient (pure; tested through the data test). */
export function lastMessageText(
  r: {
    status: RecipientStatusValue
    sentAt: Date | null
    localSendLabel: string | null
    bounceReason: string | null
    chasersSent: number
    lastChasedAt: Date | null
    replyBy: Date | null
    supplierBlocked: boolean
    lastInbound: LastInbound | null
    quote: { supplierRef: string | null; quoteDate: Date | null; receivedAt: Date; summaryEn: string | null } | null
    question: { question: string; createdAt: Date } | null
  },
  now: Date
): string {
  const d = (x: Date) => formatDate(x, { now })
  const said = r.lastInbound ? (r.lastInbound.summaryEn ?? r.lastInbound.snippet ?? r.lastInbound.subject) : null
  switch (r.status) {
    case 'withdrawn':
      return `${r.supplierBlocked ? 'Supplier blocked' : 'Withdrawn'} · not counted`
    case 'draft':
      return 'Draft ready'
    case 'awaiting_approval':
      return 'Waiting for your approval'
    case 'scheduled':
      return r.localSendLabel?.split(' = ')[0] ?? 'Scheduled'
    case 'bounced':
      return r.bounceReason ?? 'Bounced'
    case 'auto_reply':
      return r.lastInbound
        ? `Out of office · ${r.lastInbound.fromName ?? r.lastInbound.fromAddress}`
        : 'Out of office'
    case 'replied_question':
      return r.question ? `“${r.question.question}” · ${d(r.question.createdAt)}` : (said ?? 'Asked a question')
    case 'quoted':
      return r.quote
        ? [r.quote.supplierRef, d(r.quote.quoteDate ?? r.quote.receivedAt)].filter(Boolean).join(' · ')
        : (said ?? 'Quoted')
    case 'partial_quote':
      return r.quote?.summaryEn ?? said ?? 'Part of the lines quoted'
    case 'regretted':
      return said ? `“${said}”` : 'Regretted'
    case 'no_reply':
      return r.chasersSent > 0 && r.lastChasedAt
        ? `Chaser ${r.chasersSent} · ${d(r.lastChasedAt)}`
        : r.replyBy
          ? `No reply by ${d(r.replyBy)}`
          : 'No reply'
    case 'sent':
    case 'opened':
      return r.sentAt ? `${d(r.sentAt)} ${formatTime(r.sentAt)}` : 'Sent'
  }
}

export async function getRfqTracker(
  enquiryRef: string,
  filter: TrackerFilter = 'all',
  now = new Date()
): Promise<RfqTracker | null> {
  const enquiry = await opsDb.enquiry.findUnique({
    where: { ref: enquiryRef },
    select: {
      id: true,
      ref: true,
      rfqs: {
        where: { status: { not: 'released' } },
        orderBy: { ref: 'asc' },
        select: {
          ref: true,
          status: true,
          replyBy: true,
          tradeGroup: { select: { name: true, replyBy: true, _count: { select: { lines: true } } } },
          _count: { select: { lines: { where: { droppedAt: null } } } },
          recipients: {
            where: { removedAt: null },
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              status: true,
              linesQuoted: true,
              replyBy: true,
              chasersSent: true,
              lastChasedAt: true,
              escalatedAt: true,
              outOfOfficeUntil: true,
              sentAt: true,
              localSendLabel: true,
              bounceReason: true,
              threadId: true,
              supplier: { select: { name: true, supplierProfile: { select: { tier: true } } } },
              thread: {
                select: {
                  messages: {
                    where: { direction: 'inbound' },
                    orderBy: { sentAt: 'desc' },
                    take: 1,
                    select: {
                      fromName: true,
                      fromAddress: true,
                      subject: true,
                      snippet: true,
                      summaryEn: true,
                      sentAt: true,
                      outOfOfficeUntil: true,
                    },
                  },
                },
              },
              quotes: {
                where: { status: { notIn: ['rejected', 'superseded', 'duplicate'] } },
                orderBy: { receivedAt: 'desc' },
                take: 1,
                select: { supplierRef: true, quoteDate: true, receivedAt: true, summaryEn: true },
              },
              questions: {
                where: { status: { in: ['received', 'bundled', 'relayed'] } },
                orderBy: { createdAt: 'desc' },
                take: 1,
                select: { question: true, createdAt: true },
              },
            },
          },
        },
      },
    },
  })
  if (!enquiry) return null
  const openedTracking = await getSetting('rfq.opened_tracking')
    .then((v) => v.enabled)
    .catch(() => false)

  const all: TrackerRow[] = []
  for (const rfq of enquiry.rfqs) {
    const group = rfq.tradeGroup?.name ?? 'Ungrouped'
    const label = `${rfq.ref} · ${group}`
    // The lines as sent; before drafting (no RFQ lines yet), the group's lines.
    const total = rfq._count.lines || (rfq.tradeGroup?._count.lines ?? 0)
    if (rfq.recipients.length === 0) {
      const replyBy = rfq.replyBy ?? rfq.tradeGroup?.replyBy ?? null
      all.push({
        key: rfq.ref,
        groupLabel: label,
        rfqRef: rfq.ref,
        supplier: null,
        status: null,
        word: RECIPIENT_STATUS_WORD.draft,
        chipLabel: RECIPIENT_STATUS_WORD.draft,
        lines: EMPTY,
        replyBy: replyBy ? formatDate(replyBy, { now }) : EMPTY,
        chasers: EMPTY,
        lastMessage: 'Waiting for research',
        threadId: null,
        notCounted: false,
        bucket: bucketOf(null, false),
      })
      continue
    }
    rfq.recipients.forEach((r, i) => {
      const status = r.status as RecipientStatusValue
      const word = RECIPIENT_STATUS_WORD[status]
      const unsent = status === 'draft' || status === 'awaiting_approval' || status === 'scheduled'
      const withdrawn = status === 'withdrawn'
      const lastInbound = r.thread?.messages[0] ?? null
      const ooo = r.outOfOfficeUntil ?? lastInbound?.outOfOfficeUntil ?? null
      all.push({
        key: r.id,
        groupLabel: i === 0 ? label : null,
        rfqRef: rfq.ref,
        supplier: r.supplier.name,
        status,
        word,
        chipLabel: status === 'auto_reply' && ooo ? `${word} · until ${formatDate(ooo, { now })}` : word,
        lines:
          unsent || withdrawn || status === 'bounced' ? EMPTY : `${Math.min(r.linesQuoted, total)}/${total}`,
        replyBy: withdrawn || status === 'bounced' || !r.replyBy ? EMPTY : formatDate(r.replyBy, { now }),
        chasers: status === 'draft' || status === 'awaiting_approval' || withdrawn ? EMPTY : String(r.chasersSent),
        lastMessage: lastMessageText(
          {
            status,
            sentAt: r.sentAt,
            localSendLabel: r.localSendLabel,
            bounceReason: r.bounceReason,
            chasersSent: r.chasersSent,
            lastChasedAt: r.lastChasedAt,
            replyBy: r.replyBy,
            supplierBlocked: r.supplier.supplierProfile?.tier === 'blocked',
            lastInbound,
            quote: r.quotes[0] ?? null,
            question: r.questions[0] ?? null,
          },
          now
        ),
        threadId: r.threadId,
        notCounted: withdrawn,
        bucket: bucketOf(status, !!r.escalatedAt),
      })
    })
  }

  const counts: Record<TrackerFilter, number> = {
    all: all.length,
    'needs-you': all.filter((r) => r.bucket === 'needs-you').length,
    waiting: all.filter((r) => r.bucket === 'waiting').length,
    quoted: all.filter((r) => r.bucket === 'quoted').length,
  }
  const shown = filter === 'all' ? all : all.filter((r) => r.bucket === filter)
  // A filtered list still names each row's RFQ on its first shown row.
  let last = ''
  const rows = shown.map((r) => {
    const first = r.rfqRef !== last
    last = r.rfqRef
    const group = all.find((x) => x.rfqRef === r.rfqRef && x.groupLabel)?.groupLabel ?? null
    return { ...r, groupLabel: first ? group : null }
  })
  return { enquiryId: enquiry.id, enquiryRef: enquiry.ref, filter, counts, rows, total: all.length, openedTracking }
}
