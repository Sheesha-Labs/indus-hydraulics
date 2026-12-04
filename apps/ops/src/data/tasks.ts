import 'server-only'
import { shiftWeek, weekOf, type TasksAuto } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { z } from 'zod'
import type { OpsUser } from '../lib/access-core'
import { listCalendarItems, type CalendarWeek } from '../server/tasks/calendar'

/** Board 56's URL state: the week (its Monday), the view and whose tasks. */
export const tasksParams = z.object({
  week: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .catch(undefined),
  view: z.enum(['day', 'week', 'list']).optional().catch(undefined),
  assignee: z.enum(['me', 'owner', 'helper']).optional().catch(undefined),
  task: z.uuid().optional().catch(undefined),
})
export type TasksParams = z.output<typeof tasksParams>

export interface TasksPage {
  week: CalendarWeek
  prev: string
  next: string
  view: 'day' | 'week' | 'list'
  /** Whose calendar this is. */
  person: { id: string; name: string; role: 'owner' | 'helper' }
  people: Array<{ id: string; name: string; role: 'owner' | 'helper' }>
  auto: { value: TasksAuto; version: number; canEdit: boolean }
  /** The task opened from the calendar or a link (?task=). */
  selected: {
    id: string
    title: string
    status: 'open' | 'done' | 'cancelled'
    dueAt: string | null
    notes: string | null
    ref: string | null
    assignee: string | null
  } | null
  now: string
}

export async function tasksPage(user: OpsUser, p: TasksParams, now = new Date()): Promise<TasksPage> {
  const monday = p.week ? weekOf(new Date(`${p.week}T12:00:00+04:00`)) : weekOf(now)
  const [people, auto, selected] = await opsDb.$transaction([
    opsDb.user.findMany({
      where: { status: 'active' },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, role: true },
    }),
    opsDb.settingsEntry.findUnique({ where: { key: 'tasks.auto' }, select: { value: true, version: true } }),
    opsDb.task.findFirst({
      where: {
        id: p.task ?? '00000000-0000-0000-0000-000000000000',
        ...(user.role === 'owner' ? {} : { OR: [{ assigneeId: user.id }, { assigneeId: null }] }),
      },
      select: {
        id: true,
        title: true,
        status: true,
        dueAt: true,
        notes: true,
        enquiry: { select: { ref: true } },
        assignee: { select: { name: true } },
      },
    }),
  ])
  const wanted =
    user.role === 'owner' && p.assignee && p.assignee !== 'me'
      ? people.find((x) => x.role === p.assignee)
      : people.find((x) => x.id === user.id)
  const person = wanted ?? { id: user.id, name: user.name, role: user.role }
  const week = await listCalendarItems({ monday, assigneeId: person.id, now })
  return {
    week,
    prev: shiftWeek(monday, -1),
    next: shiftWeek(monday, 1),
    view: p.view ?? 'week',
    person: { id: person.id, name: person.name, role: person.role as 'owner' | 'helper' },
    people: people.map((x) => ({ id: x.id, name: x.name, role: x.role as 'owner' | 'helper' })),
    auto: {
      value: (auto?.value as TasksAuto | undefined) ?? {
        supplierChase: true,
        callback: true,
        paymentFollowUp: true,
      },
      version: auto?.version ?? 0,
      canEdit: user.role === 'owner',
    },
    selected: selected
      ? {
          id: selected.id,
          title: selected.title,
          status: selected.status,
          dueAt: selected.dueAt?.toISOString() ?? null,
          notes: selected.notes,
          ref: selected.enquiry?.ref ?? null,
          assignee: selected.assignee?.name ?? null,
        }
      : null,
    now: now.toISOString(),
  }
}
