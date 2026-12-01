import 'server-only'
import {
  localTimeLabel,
  RECIPIENT_STATUS_WORD,
  tzForCountry,
  type RecipientStatusValue,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { formatDate } from '@indus/ops-ui/format'
import type { OpsUser } from '../lib/access'
import { chaserRules } from '../server/sourcing/chasers'
import { LEVEL_LABEL } from './proposal-mapper'
import { REVIEW_SELECT, reviewCardOf, type ReviewCard } from './review'

/**
 * Board 138 · Chasing (S14-T02). Two reads each, plus the chase rule (a setting):
 *
 *   getRecipientDetail  one supplier on one IH-RFQ: the timeline (sent, reply-by, each chaser with who sent it and
 *                       at which level, the escalation), the last chaser exactly as it went in the same thread, the
 *                       out-of-office notes (reply-by moved; a stand-in proposed as Cc), the rule, and the open card
 *                       (the escalation, else the next chaser) drawn as Review draws it
 *   getChasing          the RFQs tab's Chasing view: every supplier still being chased, its next chaser time in
 *                       their zone with the Dubai time, and the chaser card waiting (for batch approve)
 */
export interface ChaseTimelineItem {
  key: string
  date: string
  dateTime: string
  title: string
  sub: string | null
  mark: 'done' | 'warn' | 'assistant' | 'current'
}

export interface RecipientDetail {
  enquiryRef: string
  rfqRef: string
  recipientId: string
  supplier: string
  statusWord: string
  levelLabel: string
  timeline: ChaseTimelineItem[]
  lastChaser: {
    n: number
    subject: string
    from: string
    to: string
    cc: string | null
    bodyText: string
    state: string
  } | null
  outOfOffice: Array<{ key: string; title: string; sub: string; ok: boolean }>
  rule: { first: string; every: string; escalate: string }
  card: ReviewCard | null
  /** No card: when the next chaser goes ("Mon 09:00 Osaka = 04:00 Dubai"). */
  nextChaser: string | null
}

const DAY = (d: Date) => formatDate(d)
const days = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`

export async function getRecipientDetail(
  enquiryRef: string,
  rfqRef: string,
  supplierId: string,
  user: OpsUser,
  now = new Date()
): Promise<RecipientDetail | null> {
  const r = await opsDb.supplierRfqRecipient.findFirst({
    where: { supplierId, rfq: { ref: rfqRef, enquiry: { ref: enquiryRef } } },
    select: {
      id: true,
      status: true,
      sentAt: true,
      replyBy: true,
      chasersSent: true,
      escalatedAt: true,
      nextChaseAt: true,
      outOfOfficeUntil: true,
      supplierTimezone: true,
      proposedCcContactId: true,
      supplier: { select: { name: true, country: true } },
      rfq: { select: { id: true, ref: true, enquiry: { select: { ref: true } } } },
      chasers: {
        orderBy: { n: 'asc' },
        select: { n: true, status: true, dueAt: true, actionId: true, skipReason: true },
      },
      contact: { select: { name: true, email: true } },
      thread: {
        select: {
          messages: {
            where: { classification: 'auto_reply' },
            orderBy: { sentAt: 'desc' },
            take: 3,
            select: { id: true, fromName: true, fromAddress: true, outOfOfficeUntil: true, sentAt: true },
          },
          outbound: {
            where: { kind: 'supplier_chaser', status: { notIn: ['cancelled', 'superseded'] } },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              subject: true,
              bodyText: true,
              toAddresses: true,
              ccAddresses: true,
              status: true,
              sentAt: true,
              idempotencyKey: true,
              mailbox: { select: { address: true } },
            },
          },
        },
      },
    },
  })
  if (!r) return null
  const actionIds = r.chasers.map((c) => c.actionId).filter((x): x is string => !!x)
  const [actions, open, setting, moved, standIn, rules] = await Promise.all([
    opsDb.assistantAction.findMany({
      where: { id: { in: actionIds } },
      select: { id: true, levelAtTime: true, decidedBy: { select: { name: true } } },
    }),
    opsDb.assistantAction.findFirst({
      where: {
        actionKey: 'chase_suppliers',
        state: { in: ['proposed', 'later'] },
        OR: [
          { subjectType: 'supplier_rfq_recipient', subjectId: r.id },
          {
            subjectType: 'supplier_rfq',
            subjectId: r.rfq.id,
            // One card per (rfq, n): its idempotency key is actionKey:subjectType:subjectId:sourceVersion.
            idempotencyKey: {
              in: r.chasers
                .filter((c) => c.status === 'proposed')
                .map((c) => `chase_suppliers:supplier_rfq:${r.rfq.id}:n${c.n}`),
            },
          },
        ],
      },
      orderBy: { createdAt: 'desc' },
      ...REVIEW_SELECT,
    }),
    opsDb.autopilotSetting.findUnique({ where: { actionKey: 'chase_suppliers' }, select: { level: true } }),
    opsDb.activityEvent.findFirst({
      where: { subjectId: r.id, note: { startsWith: 'Reply-by moved from' } },
      orderBy: { at: 'desc' },
      select: { note: true },
    }),
    r.proposedCcContactId
      ? opsDb.contact.findUnique({ where: { id: r.proposedCcContactId }, select: { name: true, email: true } })
      : null,
    chaserRules(),
  ])
  const tz = r.supplierTimezone ?? tzForCountry(r.supplier.country)
  const owner = await ownerFirstName()
  const timeline: ChaseTimelineItem[] = []
  const add = (key: string, d: Date, title: string, sub: string | null, mark: ChaseTimelineItem['mark']) =>
    timeline.push({ key, date: DAY(d), dateTime: d.toISOString().slice(0, 10), title, sub, mark })
  if (r.sentAt) add('sent', r.sentAt, 'RFQ sent from purchase@', null, 'done')
  if (r.replyBy) add('reply-by', r.replyBy, 'Reply-by', null, 'done')
  for (const c of r.chasers) {
    const a = actions.find((x) => x.id === c.actionId)
    const who = a?.decidedBy ? `Approved by ${a.decidedBy.name}` : `Assistant${a ? ` · ${LEVEL_LABEL[a.levelAtTime]}` : ''}`
    if (c.status === 'sent') {
      const last = c.n === r.chasersSent && !!r.escalatedAt
      add(`chaser-${c.n}`, c.dueAt, `Chaser ${c.n} sent${last ? ' · no reply' : ''}`, who, last ? 'warn' : 'done')
    } else if (c.status === 'proposed' || c.status === 'scheduled' || c.status === 'planned') {
      add(
        `chaser-${c.n}`,
        c.dueAt,
        `Chaser ${c.n} ${c.status === 'scheduled' ? 'scheduled' : c.status === 'proposed' ? 'waiting for you' : 'due'}`,
        localTimeLabel(c.dueAt, tz),
        'current'
      )
    }
  }
  if (r.escalatedAt)
    add(
      'escalated',
      r.escalatedAt,
      `Escalated to ${owner}`,
      'Card on the right · Today › Waiting on you',
      'assistant'
    )

  const chaserEmail = r.thread?.outbound[0] ?? null
  const chaserN = chaserEmail ? Number(chaserEmail.idempotencyKey.split(':')[2] ?? 0) : 0
  const outOfOffice: RecipientDetail['outOfOffice'] = []
  const ooo = r.outOfOfficeUntil ?? r.thread?.messages.find((m) => m.outOfOfficeUntil)?.outOfOfficeUntil ?? null
  if (ooo) {
    const m = r.thread?.messages[0]
    outOfOffice.push({
      key: 'away',
      title: `${m?.fromName ?? r.contact?.name ?? 'Their contact'} away until ${DAY(ooo)}`,
      sub: moved?.note ?? 'Chasers wait until after the return',
      ok: false,
    })
  }
  if (standIn?.email)
    outOfOffice.push({
      key: 'stand-in',
      title: `Colleague named: ${standIn.name ? `${standIn.name}, ` : ''}${standIn.email}`,
      sub: 'Proposed as a CC on the next message',
      ok: true,
    })

  const card = open ? reviewCardOf(open, user, now) : null
  return {
    enquiryRef: r.rfq.enquiry.ref,
    rfqRef: r.rfq.ref,
    recipientId: r.id,
    supplier: r.supplier.name,
    statusWord: RECIPIENT_STATUS_WORD[r.status as RecipientStatusValue].toLowerCase(),
    levelLabel: setting ? LEVEL_LABEL[setting.level] : 'Asks you',
    timeline: timeline.sort((a, b) => a.dateTime.localeCompare(b.dateTime)),
    lastChaser: chaserEmail
      ? {
          n: chaserN,
          subject: chaserEmail.subject,
          from: chaserEmail.mailbox?.address ?? 'purchase@',
          to: chaserEmail.toAddresses.join(', '),
          cc: chaserEmail.ccAddresses.join(', ') || null,
          bodyText: chaserEmail.bodyText ?? '',
          state: chaserEmail.status,
        }
      : null,
    outOfOffice,
    rule: {
      first: `${days(rules.firstAfterWorkingDays, 'working day')} after reply-by`,
      every: `every ${days(rules.everyWorkingDays, 'working day')}`,
      escalate: `after ${days(rules.max, 'chaser')}`,
    },
    card,
    nextChaser: !card && r.nextChaseAt ? localTimeLabel(r.nextChaseAt, tz) : null,
  }
}

async function ownerFirstName(): Promise<string> {
  const o = await opsDb.user.findFirst({ where: { role: 'owner', status: 'active' }, select: { name: true } })
  return o?.name.split(' ')[0] ?? 'the Owner'
}

export interface ChasingRow {
  key: string
  recipientId: string
  supplierId: string
  rfqRef: string
  supplier: string
  status: RecipientStatusValue
  replyBy: string
  chasers: string
  nextChaser: string
  /** The chaser card waiting for this supplier, if any (batch approve takes these only). */
  card: { actionId: string; version: number; ref: string; n: number } | null
  escalated: boolean
}

export interface ChasingView {
  enquiryRef: string
  rows: ChasingRow[]
  max: number
}

const CHASED: RecipientStatusValue[] = ['sent', 'opened', 'auto_reply', 'no_reply', 'partial_quote', 'replied_question']

export async function getChasing(enquiryRef: string): Promise<ChasingView | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref: enquiryRef },
    select: {
      ref: true,
      rfqs: {
        where: { status: 'sent' },
        orderBy: { ref: 'asc' },
        select: {
          id: true,
          ref: true,
          recipients: {
            where: { removedAt: null, status: { in: CHASED } },
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              status: true,
              replyBy: true,
              chasersSent: true,
              escalatedAt: true,
              nextChaseAt: true,
              supplierTimezone: true,
              supplier: { select: { id: true, name: true, country: true } },
              chasers: { where: { status: 'proposed' }, select: { n: true, actionId: true } },
            },
          },
        },
      },
    },
  })
  if (!e) return null
  const actionIds = e.rfqs.flatMap((q) =>
    q.recipients.flatMap((r) => r.chasers.map((c) => c.actionId).filter((x): x is string => !!x))
  )
  const [cards, rules] = await Promise.all([
    opsDb.assistantAction.findMany({
      where: { id: { in: actionIds }, state: { in: ['proposed', 'later'] }, actionKey: 'chase_suppliers' },
      select: { id: true, version: true, ref: true },
    }),
    chaserRules(),
  ])
  const rows: ChasingRow[] = []
  for (const q of e.rfqs)
    for (const r of q.recipients) {
      const tz = r.supplierTimezone ?? tzForCountry(r.supplier.country)
      const pending = r.chasers[0]
      const a = pending?.actionId ? cards.find((c) => c.id === pending.actionId) : undefined
      rows.push({
        key: r.id,
        recipientId: r.id,
        supplierId: r.supplier.id,
        rfqRef: q.ref,
        supplier: r.supplier.name,
        status: r.status as RecipientStatusValue,
        replyBy: r.replyBy ? formatDate(r.replyBy) : '—',
        chasers: `${r.chasersSent} of ${rules.max}`,
        nextChaser: r.escalatedAt
          ? 'Escalated'
          : r.status === 'replied_question'
            ? 'Paused · question open'
            : r.nextChaseAt
              ? localTimeLabel(r.nextChaseAt, tz)
              : a
                ? 'Waiting in Review'
                : '—',
        card: a && pending ? { actionId: a.id, version: a.version, ref: a.ref, n: pending.n } : null,
        escalated: !!r.escalatedAt,
      })
    }
  return { enquiryRef: e.ref, rows, max: rules.max }
}
