import 'server-only'
import { CLIENT_STATUSES, CLIENT_STATUS_LABEL, type ClientStatusKey } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access-core'
import { getSetting } from '../server/settings/get'
import { fmtDay } from './enquiry-cockpit'

/**
 * Board 67 · Follow-up on an enquiry (S22-T02; Activity tab, ?view=follow-up). Everything since the quotation was
 * sent, oldest first, with the next touch at the end: the send, the client's opens of the online quotation (never a
 * "forwarded" claim, C39), each logged touch, mail in the client's thread, then Next. The form's inputs: the client
 * statuses with their default probabilities (settings), the quotation's currency, landed cost and locked rate for the
 * counter-offer margin (null for a viewer without margins).
 */
export const FOLLOW_UP_FILTERS = ['all', 'calls', 'email', 'views'] as const
export type FollowUpFilter = (typeof FOLLOW_UP_FILTERS)[number]

export type TimelineItem = {
  key: string
  at: string
  day: string
  kind: 'sent' | 'views' | 'call' | 'email' | 'meeting' | 'note' | 'mail_in' | 'mail_out' | 'next'
  title: string
  detail: string | null
  status: string | null
}

export type FollowUpBoard = {
  enquiryId: string
  enquiryRef: string
  quotation: {
    id: string
    number: string
    currency: string
    total: string
    sentAt: string
    status: string
    clientStatus: string | null
    probabilityPct: number | null
    expectedPoAt: string | null
    nextTouchAt: string | null
    remindersPausedUntil: string | null
    superseded: boolean
    /** For the counter-offer margin; null for a viewer without margins. */
    landedAed: number | null
    fxToAed: number | null
  } | null
  contactFirstName: string | null
  items: TimelineItem[]
  touches: number
  unresponsive: boolean
  statuses: Array<{ value: ClientStatusKey; label: string; probability: number | null }>
  canSeeMargins: boolean
}

const CHANNEL: Record<string, string> = { call: 'Call', email: 'Email', meeting: 'Meeting', view: 'View', note: 'Note' }

export async function getFollowUpBoard(ref: string, user: OpsUser, filter: FollowUpFilter = 'all'): Promise<FollowUpBoard | null> {
  const margins = user.role === 'owner' || user.canSeeMargins
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      contact: { select: { name: true } },
      quotations: {
        where: { sentAt: { not: null } },
        orderBy: { sentAt: 'desc' },
        take: 1,
        select: {
          id: true,
          number: true,
          currency: true,
          total: true,
          sentAt: true,
          status: true,
          clientStatus: true,
          probabilityPct: true,
          expectedPoAt: true,
          nextTouchAt: true,
          remindersPausedUntil: true,
          landedTotalAed: true,
          fxRateToAed: true,
          documentId: true,
          sentOutboundId: true,
          supersededBy: { select: { id: true } },
        },
      },
    },
  })
  if (!e) return null
  const q = e.quotations[0] ?? null
  const probability = await getSetting('pipeline.probability').catch(() => null)
  const table = (probability?.byClientStatus ?? {}) as Record<string, number>
  const statuses = CLIENT_STATUSES.map((s) => ({ value: s, label: CLIENT_STATUS_LABEL[s], probability: table[s] ?? null }))
  const contactFirstName = e.contact?.name?.split(/\s+/)[0] ?? null
  if (!q?.sentAt)
    return { enquiryId: e.id, enquiryRef: e.ref, quotation: null, contactFirstName, items: [], touches: 0, unresponsive: false, statuses, canSeeMargins: margins }

  const [sent, entries, events, mail, tasks] = await Promise.all([
    q.sentOutboundId
      ? opsDb.outboundEmail.findUnique({ where: { id: q.sentOutboundId }, select: { toAddresses: true, ccAddresses: true, rfcMessageId: true } })
      : Promise.resolve(null),
    opsDb.followUpEntry.findMany({
      where: { enquiryId: e.id, at: { gte: q.sentAt } },
      orderBy: { at: 'asc' },
      select: { id: true, at: true, channel: true, summary: true, clientStatus: true, byUserId: true, actionId: true },
    }),
    q.documentId
      ? opsDb.shareLinkEvent.findMany({
          where: { link: { documentId: q.documentId }, kind: { in: ['opened', 'downloaded_pdf'] } },
          orderBy: { at: 'asc' },
          select: { id: true, at: true, kind: true, isNewDevice: true },
          take: 500,
        })
      : Promise.resolve([]),
    opsDb.mailMessage.findMany({
      where: { thread: { enquiryId: e.id }, sentAt: { gt: q.sentAt }, mailbox: { role: 'client' } },
      orderBy: { sentAt: 'asc' },
      select: { id: true, sentAt: true, direction: true, subject: true, snippet: true, fromName: true, rfcMessageId: true },
      take: 100,
    }),
    opsDb.task.findMany({
      where: { enquiryId: e.id, kind: 'follow_up', status: 'open' },
      orderBy: { dueAt: 'asc' },
      select: { title: true, dueAt: true },
      take: 5,
    }),
  ])
  const users = new Map(
    (await opsDb.user.findMany({ where: { id: { in: entries.map((x) => x.byUserId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name.split(' ')[0]!])
  )
  const items: TimelineItem[] = []
  const iso = (d: Date) => d.toISOString()
  items.push({
    key: 'sent',
    at: iso(q.sentAt),
    day: fmtDay(q.sentAt),
    kind: 'sent',
    title: 'Quotation sent',
    detail: `${q.number ?? ''}${sent?.toAddresses.length ? ` to ${sent.toAddresses.join(', ')}` : ''}${sent?.ccAddresses.length ? `, cc ${sent.ccAddresses.length}` : ''}`.trim(),
    status: null,
  })
  // Opens grouped by day: "Opened · 3 views", "PDF downloaded", "a new device". Never a forwarding claim.
  const byDay = new Map<string, { at: Date; opens: number; pdf: boolean; newDevice: boolean }>()
  for (const ev of events) {
    const k = ev.at.toISOString().slice(0, 10)
    const g = byDay.get(k) ?? { at: ev.at, opens: 0, pdf: false, newDevice: false }
    if (ev.kind === 'opened') g.opens += 1
    if (ev.kind === 'downloaded_pdf') g.pdf = true
    if (ev.isNewDevice) g.newDevice = true
    byDay.set(k, g)
  }
  let first = true
  for (const [k, g] of byDay) {
    items.push({
      key: `views-${k}`,
      at: iso(g.at),
      day: fmtDay(g.at),
      kind: 'views',
      title: `${first ? 'Opened' : 'Opened again'} · ${g.opens} view${g.opens === 1 ? '' : 's'}`,
      detail: [g.pdf ? 'PDF downloaded' : null, g.newDevice ? 'on a new device' : null].filter(Boolean).join(' · ') || null,
      status: null,
    })
    first = false
  }
  for (const x of entries)
    items.push({
      key: x.id,
      at: iso(x.at),
      day: fmtDay(x.at),
      kind: x.channel === 'view' ? 'views' : (x.channel as TimelineItem['kind']),
      title: `${CHANNEL[x.channel] ?? x.channel}${x.byUserId && users.get(x.byUserId) ? ` · ${users.get(x.byUserId)}` : x.actionId ? ' · Assistant' : ''}`,
      detail: x.summary,
      status: x.clientStatus ? (CLIENT_STATUS_LABEL[x.clientStatus as ClientStatusKey] ?? x.clientStatus) : null,
    })
  for (const m of mail) {
    if (!m.sentAt || (sent?.rfcMessageId && m.rfcMessageId === sent.rfcMessageId)) continue
    items.push({
      key: m.id,
      at: iso(m.sentAt),
      day: fmtDay(m.sentAt),
      kind: m.direction === 'inbound' ? 'mail_in' : 'mail_out',
      title: m.direction === 'inbound' ? `Email · ${m.fromName ?? 'client'}` : 'Email · sent',
      detail: m.snippet ?? m.subject ?? null,
      status: null,
    })
  }
  items.sort((a, b) => a.at.localeCompare(b.at))
  const next = q.nextTouchAt ?? tasks[0]?.dueAt ?? null
  if (next && !['won', 'lost', 'superseded', 'cancelled'].includes(q.status))
    items.push({
      key: 'next',
      at: iso(next),
      day: fmtDay(next),
      kind: 'next',
      title: `Next · ${tasks[0]?.title.includes('write to') ? 'write to' : 'call'} ${contactFirstName ?? 'the client'}`,
      detail: tasks[0]?.title ?? null,
      status: null,
    })
  const keep = (i: TimelineItem) =>
    filter === 'all' ||
    i.kind === 'sent' ||
    i.kind === 'next' ||
    (filter === 'calls' && (i.kind === 'call' || i.kind === 'meeting')) ||
    (filter === 'email' && (i.kind === 'email' || i.kind === 'mail_in' || i.kind === 'mail_out')) ||
    (filter === 'views' && i.kind === 'views')
  return {
    enquiryId: e.id,
    enquiryRef: e.ref,
    quotation: {
      id: q.id,
      number: q.number ?? '',
      currency: q.currency,
      total: `${q.currency} ${Number(q.total).toLocaleString('en-US', { maximumFractionDigits: 2 })}`,
      sentAt: iso(q.sentAt),
      status: q.status,
      clientStatus: q.clientStatus,
      probabilityPct: q.probabilityPct,
      expectedPoAt: q.expectedPoAt?.toISOString().slice(0, 10) ?? null,
      nextTouchAt: q.nextTouchAt?.toISOString().slice(0, 10) ?? null,
      remindersPausedUntil: q.remindersPausedUntil?.toISOString().slice(0, 10) ?? null,
      superseded: !!q.supersededBy,
      landedAed: margins && q.landedTotalAed != null ? Number(q.landedTotalAed) : null,
      fxToAed: margins && q.fxRateToAed != null ? Number(q.fxRateToAed) : null,
    },
    contactFirstName,
    items: items.filter(keep),
    touches: entries.length,
    unresponsive: tasks.some((t) => t.title.includes('no answer')),
    statuses,
    canSeeMargins: margins,
  }
}
