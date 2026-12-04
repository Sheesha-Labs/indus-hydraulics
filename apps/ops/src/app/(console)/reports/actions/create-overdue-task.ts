'use server'

import { z } from 'zod'
import { defineAction, SafeError } from '../../../../lib/define-action'
import { createTask, TaskError } from '../../../../server/tasks/tasks'

/**
 * Board 53's only mutation (S33-T02): from an overdue row, a call or follow-up task for the person asking, linked
 * to the row's enquiry when it has one. Everything else on the report is a link to where the work is done.
 */
export const createOverdueTaskAction = defineAction({
  name: 'reports.overdue.create_task',
  schema: z.object({
    kind: z.enum(['call', 'follow_up']),
    title: z.string().trim().min(1).max(200),
    enquiryId: z.uuid().nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) =>
    ctx.withTx((tx) =>
      createTask(tx, ctx.user, {
        title: input.title,
        kind: input.kind,
        dueAt: null,
        durationMinutes: 15,
        assigneeId: ctx.user.id,
        notes: null,
        enquiryId: input.enquiryId,
      }).catch((e: unknown) => {
        if (e instanceof TaskError) throw new SafeError(e.message)
        throw e
      })
    ),
  audit: (input, out) => ({
    subjectType: 'task',
    subjectId: out.id,
    kind: 'status',
    field: 'task',
    after: { title: out.title, kind: input.kind, from: 'overdue report' },
  }),
})
