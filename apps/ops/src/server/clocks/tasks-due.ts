import 'server-only'
import { opsDb } from '@indus/ops-db'
import { raiseNotification } from '../notify/raise'
import { notifyKey } from '../notify/resolvers'
import { registerClock } from './registry'

/**
 * 'tasks.due' (S30-T05): an open, assigned task due within the next 15 minutes tells its person once ("Due 10:30 ·
 * <title>", one action: Open). The notification resolves itself when the task is done or cancelled. ops.clocks.tick
 * runs it every 15 minutes; a task whose window already passed is not announced late.
 */
const WINDOW_MS = 15 * 60_000
const TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

registerClock<{
  id: string
  title: string
  dueAt: Date
  assigneeId: string
  enquiryId: string | null
}>({
  key: 'tasks.due',
  async due(now, limit) {
    const rows = await opsDb.task.findMany({
      where: {
        status: 'open',
        assigneeId: { not: null },
        dueAt: {
          gt: new Date(now.getTime() - WINDOW_MS),
          lte: new Date(now.getTime() + WINDOW_MS),
        },
        allDay: false,
      },
      orderBy: { dueAt: 'asc' },
      take: limit,
      select: { id: true, title: true, dueAt: true, assigneeId: true, enquiryId: true },
    })
    return rows.map((r) => ({ ...r, dueAt: r.dueAt!, assigneeId: r.assigneeId! }))
  },
  async fire(t) {
    const { created } = await raiseNotification({
      event: 'task_due',
      severity: 'info',
      actionLabel: 'Open',
      title: `Due ${TIME.format(t.dueAt)} · ${t.title}`,
      dedupeKey: notifyKey('task_due', t.id),
      actionUrl: `/tasks?task=${t.id}`,
      subjectType: 'task',
      subjectId: t.id,
      ...(t.enquiryId ? { enquiryId: t.enquiryId } : {}),
      audience: [t.assigneeId],
    })
    return created ? 'raised' : 'already'
  },
})
