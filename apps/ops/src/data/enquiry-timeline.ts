import 'server-only'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access-core'
import { SUPPLIER_SIDE } from './today'

/**
 * Board 113 · the enquiry's Timeline (S09 wiring): mail on the enquiry, the Assistant's decided actions and the tasks,
 * newest first, 150 entries. Three queries. A Helper sees supplier-side actions only (as on Today): client prices
 * stay with the Owner. Field-level changes stay in History.
 */
export interface TimelineEntry {
  key: string
  at: Date
  kind: 'mail_in' | 'mail_out' | 'action' | 'task'
  title: string
  sub: string | null
  href: string | null
}

const LIMIT = 150
const STATE_WORD: Record<string, string> = {
  proposed: 'Waiting for a decision',
  queued: 'Sending',
  done: 'Done',
  rejected: 'Rejected',
  failed: 'Failed',
  undone: 'Undone',
  reverted: 'Reverted',
  corrected: 'Corrected',
}

export async function enquiryTimeline(
  enquiryRef: string,
  user: Pick<OpsUser, 'role'>
): Promise<TimelineEntry[] | null> {
  const e = await opsDb.enquiry.findUnique({ where: { ref: enquiryRef }, select: { id: true } })
  if (!e) return null
  const helper = user.role === 'helper'
  const [links, actions, tasks] = await Promise.all([
    opsDb.mailLink.findMany({
      where: { enquiryId: e.id },
      orderBy: { createdAt: 'desc' },
      take: LIMIT,
      distinct: ['messageId'],
      select: {
        message: {
          select: {
            id: true,
            direction: true,
            fromName: true,
            fromAddress: true,
            subject: true,
            sentAt: true,
            threadId: true,
          },
        },
      },
    }),
    opsDb.assistantAction.findMany({
      where: {
        enquiryId: e.id,
        state: { in: ['proposed', 'queued', 'done', 'rejected', 'failed', 'undone', 'reverted', 'corrected'] },
        ...(helper ? { actionKey: { in: [...SUPPLIER_SIDE] } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: LIMIT,
      select: {
        id: true,
        ref: true,
        headline: true,
        state: true,
        createdAt: true,
        decidedAt: true,
        doneAt: true,
      },
    }),
    opsDb.task.findMany({
      where: { enquiryId: e.id },
      orderBy: { createdAt: 'desc' },
      take: LIMIT,
      select: { id: true, title: true, status: true, createdAt: true, completedAt: true, dueAt: true },
    }),
  ])
  const out: TimelineEntry[] = [
    ...links.map(({ message: m }) => ({
      key: `m:${m.id}`,
      at: m.sentAt,
      kind: m.direction === 'inbound' ? ('mail_in' as const) : ('mail_out' as const),
      title: m.subject?.trim() || '(no subject)',
      sub: m.direction === 'inbound' ? `From ${m.fromName ?? m.fromAddress}` : 'Sent',
      href: `/mail/all/${m.threadId}`,
    })),
    ...actions.map((a) => ({
      key: `a:${a.id}`,
      at: a.doneAt ?? a.decidedAt ?? a.createdAt,
      kind: 'action' as const,
      title: a.headline,
      sub: `${a.ref} · ${STATE_WORD[a.state] ?? a.state}`,
      href: null,
    })),
    ...tasks.map((t) => ({
      key: `t:${t.id}`,
      at: t.completedAt ?? t.createdAt,
      kind: 'task' as const,
      title: t.title,
      sub: t.status === 'done' ? 'Task done' : t.status === 'cancelled' ? 'Task cancelled' : 'Task open',
      href: '/tasks',
    })),
  ]
  return out.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, LIMIT)
}
