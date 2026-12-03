'use server'

import { instantForSlot } from '@indus/ops-core'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction, SafeError } from '../../../../lib/define-action'
import { updateSetting } from '../../../../server/settings/update'
import {
  createTask,
  rescheduleTask,
  setTaskStatus,
  TaskError,
  updateTask,
} from '../../../../server/tasks/tasks'

/** Board 56 actions (S30-T05): every change goes through the tasks service and writes an activity row. */
const PATH = '/tasks'
const safe = (e: unknown): never => {
  if (e instanceof TaskError) throw new SafeError(e.message)
  throw e
}
const KINDS = [
  'general',
  'call',
  'follow_up',
  'chase',
  'payment_follow_up',
  'inspection',
  'freight_booking',
] as const

export const createTaskAction = defineAction({
  name: 'tasks.create',
  schema: z.object({
    title: z.string().trim().min(1, 'Give it a title').max(200),
    kind: z.enum(KINDS),
    dueAt: z.iso.datetime({ offset: true }).nullable(),
    durationMinutes: z.number().int().min(5).max(600),
    assigneeId: z.uuid().nullable(),
    notes: z.string().trim().max(2000).nullable(),
    enquiryRef: z
      .string()
      .regex(/^ENQ-\d{4}-\d{3,}$/, 'An enquiry reference, like ENQ-2026-0001')
      .nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const out = await ctx.withTx(async (tx) => {
      const enquiry = input.enquiryRef
        ? await tx.enquiry.findUnique({ where: { ref: input.enquiryRef }, select: { id: true } })
        : null
      if (input.enquiryRef && !enquiry) throw new SafeError('That enquiry is not here.')
      return createTask(tx, ctx.user, {
        title: input.title,
        kind: input.kind,
        dueAt: input.dueAt ? new Date(input.dueAt) : null,
        durationMinutes: input.durationMinutes,
        assigneeId: input.assigneeId ?? ctx.user.id,
        notes: input.notes,
        enquiryId: enquiry?.id ?? null,
      }).catch(safe)
    })
    revalidatePath(PATH)
    return out
  },
  audit: (input, out) => ({
    subjectType: 'task',
    subjectId: out.id,
    kind: 'status',
    field: 'task',
    after: { title: input.title, dueAt: input.dueAt },
  }),
})

export const rescheduleTaskAction = defineAction({
  name: 'tasks.reschedule',
  schema: z.object({
    id: z.uuid(),
    monday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    day: z.number().int().min(0).max(4),
    slot: z.number().int().min(0).max(17),
    durationMinutes: z.number().int().min(5).max(600),
    expectedDueAt: z.iso.datetime({ offset: true }).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const dueAt = instantForSlot(input.monday, input.day, input.slot)
    const out = await ctx.withTx((tx) =>
      rescheduleTask(tx, ctx.user, {
        id: input.id,
        dueAt,
        durationMinutes: input.durationMinutes,
        expectedDueAt: input.expectedDueAt ? new Date(input.expectedDueAt) : null,
      }).catch(safe)
    )
    revalidatePath(PATH)
    return { dueAt: dueAt.toISOString(), before: out.before?.toISOString() ?? null }
  },
  audit: (input, out) => ({
    subjectType: 'task',
    subjectId: input.id,
    kind: 'status',
    field: 'dueAt',
    ...(out.before ? { before: out.before } : {}),
    after: out.dueAt,
  }),
})

export const setTaskStatusAction = defineAction({
  name: 'tasks.status',
  schema: z.object({ id: z.uuid(), status: z.enum(['done', 'open', 'cancelled']) }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const out = await ctx.withTx((tx) =>
      setTaskStatus(tx, ctx.user, input.id, input.status).catch(safe)
    )
    revalidatePath(PATH)
    revalidatePath('/today')
    return out
  },
  audit: (input, out) => ({
    subjectType: 'task',
    subjectId: input.id,
    kind: 'status',
    field: 'status',
    before: out.before,
    after: input.status,
  }),
})

export const updateTaskAction = defineAction({
  name: 'tasks.update',
  schema: z.object({
    id: z.uuid(),
    title: z.string().trim().min(1).max(200).optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
    assigneeId: z.uuid().nullable().optional(),
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const { id, ...patch } = input
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
    await ctx.withTx((tx) => updateTask(tx, ctx.user, id, clean).catch(safe))
    revalidatePath(PATH)
    return { id }
  },
  audit: (input) => ({
    subjectType: 'task',
    subjectId: input.id,
    kind: 'other',
    field: 'task',
    after: Object.fromEntries(
      Object.entries(input).filter(([k, v]) => k !== 'id' && v !== undefined)
    ),
  }),
})

/** "Created automatically" (Owner): the three tasks.auto toggles, saved with the setting's version check. */
export const setTasksAutoAction = defineAction({
  name: 'tasks.auto',
  schema: z.object({
    value: z.object({
      supplierChase: z.boolean(),
      callback: z.boolean(),
      paymentFollowUp: z.boolean(),
    }),
    expectedVersion: z.number().int().min(0),
  }),
  roles: ['owner'],
  handler: async (input, ctx) => {
    const change = await updateSetting('tasks.auto', input.value, input.expectedVersion, ctx.user)
    revalidatePath(PATH)
    return { version: change.version }
  },
})
