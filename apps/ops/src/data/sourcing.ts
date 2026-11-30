import 'server-only'
import {
  computeReplyBy,
  dateKey,
  DEFAULT_COUNTRY_WEEKENDS,
  INDUS_TZ,
  replyByRuleText,
  shortRfqRef,
  UNSORTED_NAME,
  wallTime,
  type CalendarDate,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { formatDate } from '@indus/ops-ui/format'
import type { OpsUser } from '../lib/access'
import { holidaysFor } from '../server/mail-send/slot'
import { getSettings } from '../server/settings/get'
import { RFQ_SEQUENCE, rfqScope } from '../server/sourcing/refs'

/**
 * Board 134 · the Suppliers tab (S12-T02): the enquiry's trade groups with their lines, ref, shortlist and reply-by,
 * and the rail (refs, edit groups, reply-by rule, Draft N RFQs). Reads: the enquiry with groups → lines → RFQs →
 * recipients (one statement with include), then the month's IH-RFQ numbers (reserved, skipped, released) with the
 * Sent-mail observations that explain skips. Settings and the UAE holidays come from their cached readers.
 */
export interface LineChip {
  id: string
  no: number
  label: string
  qty: string
}

export interface GroupSupplier {
  recipientId: string
  supplierId: string
  name: string
  isNew: boolean
  removed: boolean
  reasons: string[]
}

export interface GroupView {
  id: string
  name: string
  unsorted: boolean
  ref: string | null
  rfqStatus: string | null
  sent: boolean
  lines: LineChip[]
  suppliers: GroupSupplier[]
  replyBy: string | null
  replyByTight: boolean
}

export interface RefRow {
  ref: string
  state: 'reserved_here' | 'skipped' | 'released' | 'reserved_elsewhere'
  detail: string
  /** The Mail search for a skipped ref. */
  mailHref?: string
}

export interface SuppliersTab {
  id: string
  ref: string
  stage: string
  seriesSeeded: boolean
  nextFree: string | null
  groups: GroupView[]
  ungrouped: LineChip[]
  refs: RefRow[]
  replyByText: string
  /** Groups ready for RFQ drafts: a ref, lines, at least one supplier and nothing sent. */
  draftable: number
  canEdit: boolean
  grouped: boolean
}

const SENT = new Set([
  'sent',
  'opened',
  'auto_reply',
  'bounced',
  'replied_question',
  'partial_quote',
  'quoted',
  'regretted',
  'no_reply',
])

const qtyLabel = (q: { toString(): string }, uom: string) => {
  const n = Number(q.toString())
  const s = Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '')
  return uom && uom.toLowerCase() !== 'pcs' && uom.toLowerCase() !== 'ea' ? `${s} ${uom}` : s
}

function todayDubai(now: Date): CalendarDate {
  const w = wallTime(now, INDUS_TZ)
  return { year: w.year, month: w.month, day: w.day }
}

export async function getSuppliersTab(
  ref: string,
  user: Pick<OpsUser, 'role'>,
  now = new Date()
): Promise<SuppliersTab | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      stage: true,
      deadline: true,
      lines: {
        where: { cancelledAt: null, tradeGroupId: null, status: { notIn: ['regretted', 'not_quoted'] } },
        orderBy: { no: 'asc' },
        select: { id: true, no: true, description: true, qty: true, uom: true, part: { select: { partNo: true } } },
      },
      tradeGroups: {
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          name: true,
          replyBy: true,
          lines: {
            where: { cancelledAt: null },
            orderBy: { no: 'asc' },
            select: {
              id: true,
              no: true,
              description: true,
              qty: true,
              uom: true,
              part: { select: { partNo: true } },
            },
          },
          rfqs: {
            where: { status: { notIn: ['released', 'withdrawn'] }, kind: 'primary' },
            orderBy: { createdAt: 'asc' },
            take: 1,
            select: {
              ref: true,
              status: true,
              recipients: {
                orderBy: { createdAt: 'asc' },
                select: {
                  id: true,
                  status: true,
                  sentAt: true,
                  firstContact: true,
                  removedAt: true,
                  replyBy: true,
                  supplier: { select: { id: true, name: true, country: true } },
                },
              },
            },
          },
        },
      },
    },
  })
  if (!e) return null

  const scope = rfqScope(now)
  const [numbers, seq] = await Promise.all([
    opsDb.issuedNumber.findMany({
      where: { sequenceKey: RFQ_SEQUENCE, scope },
      orderBy: { value: 'asc' },
      select: { formatted: true, status: true, recordId: true, releasedAt: true },
    }),
    opsDb.numberSequence.findUnique({
      where: { key: RFQ_SEQUENCE },
      select: {
        seededAt: true,
        observations: {
          where: { scope, source: 'gmail_sent' },
          select: { formatted: true, observedAt: true },
        },
      },
    }),
  ])
  const [settings, holidays] = await Promise.all([
    getSettings(['rfq.reply_by', 'calendar.country_weekends'] as const),
    holidaysFor(['AE'], now),
  ])
  const [rule, weekends] = settings
  const today = todayDubai(now)
  const deadline = e.deadline ? todayDubai(e.deadline) : null
  const label = (d: CalendarDate) => formatDate(new Date(`${dateKey(d)}T08:00:00Z`), { now })

  const chip = (l: (typeof e.lines)[number]): LineChip => ({
    id: l.id,
    no: l.no,
    label: l.description.slice(0, 80),
    qty: qtyLabel(l.qty, l.uom),
  })

  const groups: GroupView[] = e.tradeGroups.map((g) => {
    const rfq = g.rfqs[0] ?? null
    const recipients = rfq?.recipients ?? []
    const sent = recipients.some((r) => SENT.has(r.status) || !!r.sentAt)
    const live = recipients.filter((r) => !r.removedAt)
    // The group's reply-by: stored once drafted, else the rule for the latest-replying supplier asked.
    let replyBy: string | null = g.replyBy ? label(todayDubai(g.replyBy)) : null
    let tight = false
    if (!replyBy && rfq) {
      const dates = (live.length ? live : [null]).map((r) =>
        computeReplyBy({
          sendDate: today,
          clientDeadline: deadline,
          supplierCountry: r?.supplier.country ?? null,
          rule,
          holidays,
          weekends: weekends ?? DEFAULT_COUNTRY_WEEKENDS,
        })
      )
      const latest = dates.reduce((a, b) => (dateKey(b.date) > dateKey(a.date) ? b : a))
      replyBy = label(latest.date)
      tight = dates.some((d) => d.tooTight)
    }
    return {
      id: g.id,
      name: g.name,
      unsorted: g.name === UNSORTED_NAME,
      ref: rfq?.ref ?? null,
      rfqStatus: rfq?.status ?? null,
      sent,
      lines: g.lines.map(chip),
      suppliers: recipients.map((r) => ({
        recipientId: r.id,
        supplierId: r.supplier.id,
        name: r.supplier.name,
        isNew: r.firstContact,
        removed: !!r.removedAt,
        reasons: [],
      })),
      replyBy,
      replyByTight: tight,
    }
  })

  const ours = new Set(groups.map((g) => g.ref).filter((r): r is string => !!r))
  const seenAt = new Map((seq?.observations ?? []).map((o) => [o.formatted, o.observedAt]))
  const refs: RefRow[] = []
  const reservedHere = numbers.filter((n) => ours.has(n.formatted)).map((n) => shortRfqRef(n.formatted))
  for (const n of numbers) {
    if (n.status === 'void' && seenAt.has(n.formatted))
      refs.push({
        ref: n.formatted,
        state: 'skipped',
        detail: `Already in Sent mail (seen ${formatDate(seenAt.get(n.formatted)!, { now })})`,
        mailHref: `/mail/all?q=${encodeURIComponent(n.formatted)}`,
      })
    else if (n.status === 'released')
      refs.push({ ref: n.formatted, state: 'released', detail: 'Released · nothing was sent; next to be reused' })
  }
  if (reservedHere.length)
    refs.push({
      ref: reservedHere.join(', '),
      state: 'reserved_here',
      detail: 'Reserved for this enquiry',
    })

  const ended = ['won', 'lost', 'regretted', 'closed'].includes(e.stage)
  const draftable = groups.filter(
    (g) => g.ref && !g.sent && g.lines.length && g.suppliers.some((s) => !s.removed)
  ).length
  const nextFree = seq?.seededAt
    ? ((
        await opsDb.$queryRaw<Array<{ n: string | null }>>`SELECT ops.peek_number(${RFQ_SEQUENCE}, ${scope}) AS n`
      )[0]?.n ?? null)
    : null
  return {
    id: e.id,
    ref: e.ref,
    stage: e.stage,
    seriesSeeded: !!seq?.seededAt,
    nextFree,
    groups,
    ungrouped: e.lines.map(chip),
    refs,
    replyByText: replyByRuleText(rule, deadline ? label(deadline) : null),
    draftable,
    canEdit: !ended && (user.role === 'owner' || user.role === 'helper'),
    grouped: groups.length > 0,
  }
}
