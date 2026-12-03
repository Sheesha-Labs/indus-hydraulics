import 'server-only'
import { autoAllowed, kindOfSourceKey, type GeneratedKind, type TasksAuto } from '@indus/ops-core'
import type { $Enums, Prisma } from '@indus/ops-db'

/**
 * Generated tasks (S30-T05): insert or update by `sourceKey` (unique), so a job that runs twice never makes a
 * second task, and a task a person already finished is left alone. A kind whose `tasks.auto` setting is off makes
 * no new task. Returns the task id, or null when the setting is off.
 */
export interface GeneratedTask {
  sourceKey: string
  title: string
  kind: $Enums.TaskKind
  dueAt: Date
  durationMinutes?: number
  assigneeId: string | null
  enquiryId?: string | null
  subjectType?: $Enums.RecordType | null
  subjectId?: string | null
  createdByActionId?: string | null
  notes?: string | null
}

export async function upsertGeneratedTask(
  tx: Prisma.TransactionClient,
  t: GeneratedTask
): Promise<string | null> {
  const kind = kindOfSourceKey(t.sourceKey) as GeneratedKind | null
  // The partial unique index task_source_key (S30 migration) guards the key; Prisma does not model it.
  const existing = await tx.task.findFirst({
    where: { sourceKey: t.sourceKey },
    select: { id: true, status: true },
  })
  if (existing) {
    if (existing.status === 'open')
      await tx.task.update({
        where: { id: existing.id },
        data: { title: t.title, dueAt: t.dueAt, assigneeId: t.assigneeId },
      })
    return existing.id
  }
  if (kind && !autoAllowed(kind, await tasksAuto(tx))) return null
  const row = await tx.task.create({
    data: {
      sourceKey: t.sourceKey,
      title: t.title,
      kind: t.kind,
      source: 'system',
      dueAt: t.dueAt,
      durationMinutes: t.durationMinutes ?? 30,
      assigneeId: t.assigneeId,
      enquiryId: t.enquiryId ?? null,
      subjectType: t.subjectType ?? null,
      subjectId: t.subjectId ?? null,
      createdByActionId: t.createdByActionId ?? null,
      notes: t.notes ?? null,
    },
    select: { id: true },
  })
  return row.id
}

/**
 * tasks.auto through the caller's transaction: Ops holds one pooled connection (ADR-04), so reading the setting on
 * a second connection while this transaction is open would wait for itself. A missing or malformed row allows all.
 */
async function tasksAuto(tx: Prisma.TransactionClient): Promise<TasksAuto> {
  const row = await tx.settingsEntry.findUnique({
    where: { key: 'tasks.auto' },
    select: { value: true },
  })
  const v = (row?.value ?? {}) as Partial<TasksAuto>
  return {
    supplierChase: v.supplierChase !== false,
    callback: v.callback !== false,
    paymentFollowUp: v.paymentFollowUp !== false,
  }
}
