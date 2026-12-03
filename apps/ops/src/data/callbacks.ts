import 'server-only'
import {
  CALLBACK_OPEN,
  CALLBACK_STATUS_WORD,
  type CallbackStatusValue,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import type { OpsUser } from '../lib/access'
import { getSetting } from '../server/settings/get'
import { REVIEW_SELECT, reviewCardOf, type ReviewCard } from './review'

/**
 * Board 234 · the call-back queue (S19-T04). Two reads: the tab's rows (50, oldest promise first while open, newest
 * first otherwise) with the counts per tab, then the selected call-back with its open "After the call" card.
 */
export const CALLBACK_TABS = ['open', 'called', 'enquiry', 'lead', 'closed', 'spam'] as const
export type CallbackTab = (typeof CALLBACK_TABS)[number]

export const TAB_LABEL: Record<CallbackTab, string> = {
  open: 'Open',
  called: 'Called',
  enquiry: 'Became enquiry',
  lead: 'Lead',
  closed: 'Closed',
  spam: 'Spam',
}

const TAB_STATUSES: Record<CallbackTab, readonly CallbackStatusValue[]> = {
  open: CALLBACK_OPEN,
  called: ['called'],
  enquiry: ['converted_enquiry', 'merged'],
  lead: ['converted_lead'],
  closed: ['closed'],
  spam: ['spam'],
}

const TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const DAY_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const dubaiDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(d)

/** "10:05" today, "Thu 18:40" another day. */
function when(d: Date, now: Date): string {
  return dubaiDay(d) === dubaiDay(now) ? TIME.format(d) : DAY_TIME.format(d).replace(',', '')
}

export type PromiseView =
  | { kind: 'countdown'; dueAt: string }
  | { kind: 'due'; label: string }
  | { kind: 'status'; label: string; tone: 'ok' | 'warn' | 'bad' | 'n' | 'acc' }

export interface CallbackRow {
  id: string
  name: string
  company: string | null
  phone: string
  category: string
  pagePath: string
  requested: string
  promise: PromiseView
  open: boolean
  overdue: boolean
  /** Minutes past the promise (0 when not overdue). */
  overdueMin: number
}

export interface CallbackDetail {
  id: string
  name: string
  company: string | null
  email: string
  phone: string
  category: string
  description: string | null
  pagePath: string
  requested: string
  status: CallbackStatusValue
  statusWord: string
  notes: string | null
  noAnswerCount: number
  open: boolean
  enquiryRef: string | null
  leadRef: string | null
  merged: boolean
  dueLabel: string
  push: { title: string; sentLabel: string | null }
  card: ReviewCard | null
}

export interface CallbackQueue {
  tab: CallbackTab
  counts: Record<CallbackTab, number>
  rows: CallbackRow[]
  selected: CallbackDetail | null
  deskHours: string
  onToday: { due: number; line: string | null }
}

const CATEGORY_WORD = (c: string | null) =>
  c ? c.replace(/_/g, ' ').replace(/^\w/, (x) => x.toUpperCase()) : 'Other'

function pathOf(url: string | null): string {
  if (!url) return '/'
  try {
    return new URL(url, 'https://example.invalid').pathname
  } catch {
    return url
  }
}

function promiseOf(
  r: { status: CallbackStatusValue; dueAt: Date; afterHours: boolean; receivedAt: Date },
  now: Date
): PromiseView {
  if (!(CALLBACK_OPEN as readonly string[]).includes(r.status))
    return {
      kind: 'status',
      label:
        r.status === 'converted_lead'
          ? 'Called · Lead'
          : r.status === 'converted_enquiry'
            ? 'Called · Enquiry'
            : CALLBACK_STATUS_WORD[r.status],
      tone:
        r.status === 'spam' || r.status === 'closed'
          ? 'n'
          : r.status === 'merged'
            ? 'acc'
            : 'ok',
    }
  // After hours and not yet today: the promise is an opening time, not a countdown.
  if (r.afterHours && dubaiDay(r.dueAt) !== dubaiDay(now))
    return { kind: 'due', label: `Due ${DAY_TIME.format(r.dueAt).replace(',', '')}` }
  return { kind: 'countdown', dueAt: r.dueAt.toISOString() }
}

const ROW_SELECT = {
  id: true,
  name: true,
  phoneE164: true,
  category: true,
  pageUrl: true,
  receivedAt: true,
  dueAt: true,
  afterHours: true,
  status: true,
  company: { select: { name: true } },
} as const satisfies Prisma.CallbackRequestSelect

export async function getCallbackQueue(
  user: Pick<OpsUser, 'id' | 'role' | 'canSeeMargins'>,
  q: { tab: CallbackTab; item: string | null },
  now = new Date()
): Promise<CallbackQueue> {
  const open = q.tab === 'open'
  const [grouped, rows, hours] = await Promise.all([
    opsDb.callbackRequest.groupBy({ by: ['status'], _count: { _all: true } }),
    opsDb.callbackRequest.findMany({
      where: { status: { in: [...TAB_STATUSES[q.tab]] } },
      orderBy: open ? { dueAt: 'asc' } : { receivedAt: 'desc' },
      take: 50,
      select: ROW_SELECT,
    }),
    getSetting('send.timing'),
  ])
  const counts = Object.fromEntries(
    CALLBACK_TABS.map((t) => [
      t,
      grouped
        .filter((g) => (TAB_STATUSES[t] as readonly string[]).includes(g.status))
        .reduce((n, g) => n + g._count._all, 0),
    ])
  ) as Record<CallbackTab, number>

  const view = rows.map((r): CallbackRow => {
    const status = r.status as CallbackStatusValue
    const isOpen = (CALLBACK_OPEN as readonly string[]).includes(status)
    return {
      id: r.id,
      name: r.name,
      company: r.company?.name ?? null,
      phone: r.phoneE164,
      category: CATEGORY_WORD(r.category),
      pagePath: pathOf(r.pageUrl),
      requested: when(r.receivedAt, now),
      promise: promiseOf({ ...r, status }, now),
      open: isOpen,
      overdue: isOpen && r.dueAt.getTime() < now.getTime(),
      overdueMin: isOpen ? Math.max(0, Math.round((now.getTime() - r.dueAt.getTime()) / 60_000)) : 0,
    }
  })

  const selectedId = q.item ?? view.find((r) => r.open)?.id ?? view[0]?.id ?? null
  const selected = selectedId ? await detail(selectedId, user, now) : null
  const due = view.filter((r) => r.open && r.overdue)
  const next = view.filter((r) => r.open)[0]
  return {
    tab: q.tab,
    counts,
    rows: view,
    selected,
    deskHours: `Desk hours Mon–Fri ${hours.clientHours.start}–${hours.clientHours.end} Dubai`,
    onToday: {
      due: counts.open,
      line: due[0]
        ? `${due[0].name} overdue ${due[0].overdueMin} min`
        : next
          ? `next: ${next.name}`
          : null,
    },
  }
}

async function detail(
  id: string,
  user: Pick<OpsUser, 'id' | 'role' | 'canSeeMargins'>,
  now: Date
): Promise<CallbackDetail | null> {
  const [c, cards] = await Promise.all([
    opsDb.callbackRequest.findUnique({
      where: { id },
      select: {
        ...ROW_SELECT,
        email: true,
        description: true,
        callNotes: true,
        noAnswerCount: true,
        lastAlertAt: true,
        enquiry: { select: { ref: true } },
        lead: { select: { ref: true } },
      },
    }),
    opsDb.assistantAction.findMany({
      where: {
        subjectType: 'callback_request',
        subjectId: id,
        actionKey: 'log_call_follow_up',
        surface: 'review',
        state: { in: ['proposed', 'later'] },
      },
      orderBy: { createdAt: 'desc' },
      take: 1,
      ...REVIEW_SELECT,
    }),
  ])
  if (!c) return null
  const status = c.status as CallbackStatusValue
  const isOpen = (CALLBACK_OPEN as readonly string[]).includes(status)
  return {
    id: c.id,
    name: c.name,
    company: c.company?.name ?? null,
    email: c.email,
    phone: c.phoneE164,
    category: CATEGORY_WORD(c.category),
    description: c.description,
    pagePath: pathOf(c.pageUrl),
    requested: when(c.receivedAt, now),
    status,
    statusWord: CALLBACK_STATUS_WORD[status],
    notes: c.callNotes,
    noAnswerCount: c.noAnswerCount,
    open: isOpen,
    enquiryRef: c.enquiry?.ref ?? null,
    leadRef: c.lead?.ref ?? null,
    merged: status === 'merged',
    dueLabel: when(c.dueAt, now),
    push: {
      title: `Call-back for ${c.name} due in 15 min · ${CATEGORY_WORD(c.category)}`,
      sentLabel: c.lastAlertAt ? `Sent ${TIME.format(c.lastAlertAt)}` : null,
    },
    card: cards[0] ? reviewCardOf(cards[0], user, now) : null,
  }
}

/** Today's row (S07 NeedsRow): open call-backs (rows ordered by promise) and the next promise. Null when none. */
export function callbacksTodayRow(
  open: ReadonlyArray<{ name: string; dueAt: Date }>,
  now = new Date()
): { open: number; line: string; overdue: boolean } | null {
  const first = open[0]
  if (!first) return null
  const mins = Math.round((first.dueAt.getTime() - now.getTime()) / 60_000)
  return {
    open: open.length,
    overdue: mins < 0,
    line:
      mins < 0
        ? `${first.name} overdue ${-mins} min`
        : mins < 24 * 60
          ? `next due in ${mins} min`
          : `next due ${DAY_TIME.format(first.dueAt).replace(',', '')}`,
  }
}

/** The query Today runs inside its own transaction for that row. */
export function openCallbacksQuery() {
  return opsDb.callbackRequest.findMany({
    where: { status: { in: [...CALLBACK_OPEN] } },
    orderBy: { dueAt: 'asc' },
    take: 50,
    select: { name: true, dueAt: true },
  })
}
