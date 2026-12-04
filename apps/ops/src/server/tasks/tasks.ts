import 'server-only'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import { resolveByKey } from '../notify/resolve'
import { notifyKey } from '../notify/resolvers'

/**
 * Tasks (S30-T05, board 56): create, edit, reschedule with an optimistic check, complete, reopen and cancel. A Helper
 * changes only tasks assigned to them or unassigned; the Owner any. Completing or cancelling resolves the task's
 * "due" notification for everyone.
 */
export class TaskError extends Error {}

type Actor = { id: string; role: 'owner' | 'helper' }

async function mine(tx: Prisma.TransactionClient, actor: Actor, id: string) {
  const t = await tx.task.findUnique({
    where: { id },
    select: { id: true, status: true, assigneeId: true, dueAt: true, title: true, enquiryId: true },
  })
  if (!t) throw new TaskError('That task is not here.')
  if (actor.role !== 'owner' && t.assigneeId && t.assigneeId !== actor.id)
    throw new TaskError('That task belongs to someone else.')
  return t
}

export interface NewTask {
  title: string
  kind: $Enums.TaskKind
  dueAt: Date | null
  durationMinutes: number
  assigneeId: string | null
  notes: string | null
  enquiryId: string | null
}

export async function createTask(tx: Prisma.TransactionClient, actor: Actor, t: NewTask) {
  if (actor.role !== 'owner' && t.assigneeId && t.assigneeId !== actor.id)
    throw new TaskError('Only the Owner assigns a task to someone else.')
  return tx.task.create({
    data: { ...t, source: 'manual', createdById: actor.id },
    select: { id: true, title: true },
  })
}

export async function updateTask(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
  patch: {
    title?: string
    notes?: string | null
    assigneeId?: string | null
    kind?: $Enums.TaskKind
  }
) {
  const before = await mine(tx, actor, id)
  if (patch.assigneeId !== undefined && actor.role !== 'owner' && patch.assigneeId !== actor.id)
    throw new TaskError('Only the Owner assigns a task to someone else.')
  await tx.task.update({ where: { id }, data: patch })
  return before
}

/**
 * Move a task. `expectedDueAt` is the time the person saw: if someone moved it meanwhile, nothing changes and the
 * person is told to look again.
 */
export async function rescheduleTask(
  tx: Prisma.TransactionClient,
  actor: Actor,
  input: { id: string; dueAt: Date; durationMinutes: number; expectedDueAt: Date | null }
) {
  const before = await mine(tx, actor, input.id)
  if (before.status !== 'open') throw new TaskError('Only an open task can be moved.')
  const { count } = await tx.task.updateMany({
    where: { id: input.id, status: 'open', dueAt: input.expectedDueAt },
    data: { dueAt: input.dueAt, durationMinutes: input.durationMinutes },
  })
  if (count === 0) throw new TaskError('Someone moved this task meanwhile. Look again.')
  return { before: before.dueAt }
}

export async function setTaskStatus(
  tx: Prisma.TransactionClient,
  actor: Actor,
  id: string,
  status: 'done' | 'open' | 'cancelled'
) {
  const before = await mine(tx, actor, id)
  if (before.status === status) return { before: before.status }
  await tx.task.update({
    where: { id },
    data: { status, completedAt: status === 'done' ? new Date() : null },
  })
  if (status !== 'open') await resolveByKey(notifyKey('task_due', id), 'task_done', tx)
  return { before: before.status }
}

/** "My tasks": the person's open tasks and today's finished ones, soonest first. */
export function myTasks(userId: string, since: Date) {
  return opsDb.task.findMany({
    where: {
      assigneeId: userId,
      OR: [{ status: 'open' }, { status: 'done', completedAt: { gte: since } }],
    },
    orderBy: [{ status: 'asc' }, { dueAt: 'asc' }],
    take: 30,
    select: {
      id: true,
      title: true,
      status: true,
      dueAt: true,
      kind: true,
      enquiry: { select: { ref: true } },
    },
  })
}
