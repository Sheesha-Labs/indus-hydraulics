'use server'

import { fmtDayMonth } from '@indus/ops-core'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { emitEvent } from '../../../../../../inngest/emit'
import { writeAudit } from '../../../../../../lib/audit'
import { defineAction, SafeError } from '../../../../../../lib/define-action'
import { isAssistantPaused } from '../../../../../../server/assistant/state'
import { createTask } from '../../../../../../server/tasks/tasks'
import {
  flagTender,
  tenderFields,
  tenderForm,
  unflagTender,
  updateTenderDates,
} from '../../../../../../server/tenders/flag'
import {
  loadPlan,
  markPlanStepDone,
  TENDER_DATES_CHANGED,
  TENDER_FLAGGED,
} from '../../../../../../server/tenders/plan'

/**
 * (decision) flag, dates and unflag write their activity rows inside their own transaction instead of through
 * defineAction's `audit`, because `audit` runs the handler inside a transaction: the pause read and the event
 * must happen outside it (one pooled connection, ADR-04; the job must see the committed tender).
 *
 * Board 172 actions (S32-T01): mark an enquiry as a tender, edit the tender's dates (optimistic version; a moved
 * reply-by is proposed to suppliers, never sent), turn it back (Owner, while preparing), the "Call … suppliers"
 * task and marking compare or internal review done on the plan.
 */
const ref = z.string().regex(/^ENQ-\d{4}-\d{3,}$/, 'An enquiry reference, like ENQ-2026-0001')
const paths = (r: string) => {
  revalidatePath(`/enquiries/${r}`, 'layout')
}

async function enquiryOf(
  tx: {
    enquiry: {
      findUnique: (a: {
        where: { ref: string }
        select: { id: true }
      }) => Promise<{ id: string } | null>
    }
  },
  r: string
) {
  const e = await tx.enquiry.findUnique({ where: { ref: r }, select: { id: true } })
  if (!e) throw new SafeError('That enquiry is not here.')
  return e.id
}

export const flagTenderAction = defineAction({
  name: 'tenders.flag',
  schema: z.object({ enquiryRef: ref, fields: tenderFields }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const paused = await isAssistantPaused()
    const out = await ctx.withTx(async (tx) => {
      const enquiryId = await enquiryOf(tx, input.enquiryRef)
      const r = await flagTender(tx, enquiryId, input.fields, ctx.user, { now: new Date(), paused })
      await writeAudit(tx, ctx.user.id, r.audit)
      return { enquiryId, tenderId: r.tenderId }
    })
    await emitEvent({
      name: TENDER_FLAGGED,
      id: `tender-flagged:${out.tenderId}`,
      data: { tenderId: out.tenderId, enquiryId: out.enquiryId },
    })
    paths(input.enquiryRef)
    return out
  },
})

export const updateTenderDatesAction = defineAction({
  name: 'tenders.dates',
  schema: z.object({
    enquiryRef: ref,
    version: z.number().int().min(0),
    fields: tenderFields,
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const paused = await isAssistantPaused()
    const out = await ctx.withTx(async (tx) => {
      const enquiryId = await enquiryOf(tx, input.enquiryRef)
      const t = await tx.tender.findUnique({ where: { enquiryId }, select: { id: true } })
      if (!t) throw new SafeError('This enquiry is not a tender.')
      const r = await updateTenderDates(tx, t.id, input.fields, input.version, {
        now: new Date(),
        paused,
      })
      await writeAudit(tx, ctx.user.id, r.audit)
      return { enquiryId, tenderId: t.id, replyByChanges: r.replyByChanges }
    })
    await emitEvent({
      name: TENDER_DATES_CHANGED,
      id: `tender-dates:${out.tenderId}:${input.version + 1}`,
      data: {
        tenderId: out.tenderId,
        enquiryId: out.enquiryId,
        replyByChanges: out.replyByChanges,
      },
    })
    paths(input.enquiryRef)
    return { replyByChanges: out.replyByChanges.length }
  },
})

export const unflagTenderAction = defineAction({
  name: 'tenders.unflag',
  schema: z.object({ enquiryRef: ref }),
  roles: ['owner'],
  handler: async (input, ctx) => {
    await ctx.withTx(async (tx) =>
      writeAudit(
        tx,
        ctx.user.id,
        await unflagTender(tx, await enquiryOf(tx, input.enquiryRef), ctx.user)
      )
    )
    paths(input.enquiryRef)
    return { done: true }
  },
})

/** "Call both suppliers" (board 172): one call task for the person who clicked, with each late contact's phone. */
export const createTenderCallTaskAction = defineAction({
  name: 'tenders.call_task',
  schema: z.object({ enquiryRef: ref }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const out = await ctx.withTx(async (tx) => {
      const enquiryId = await enquiryOf(tx, input.enquiryRef)
      const t = await tx.tender.findUnique({
        where: { enquiryId },
        select: { id: true, tenderRef: true },
      })
      if (!t) throw new SafeError('This enquiry is not a tender.')
      const plan = await loadPlan(tx, t.id, new Date())
      const late = plan?.delay.lateRecipients ?? []
      if (late.length === 0) throw new SafeError('No supplier is past reply-by now.')
      const names = [...new Set(late.map((r) => r.supplierName))]
      const who = names.length <= 2 ? names.join(' and ') : `${names.length} suppliers`
      const task = await createTask(tx, ctx.user, {
        title: `Call ${who} about ${t.tenderRef} reply-by`,
        kind: 'call',
        dueAt: null,
        durationMinutes: 15 * Math.min(names.length, 4),
        assigneeId: ctx.user.id,
        notes: late
          .map(
            (r) =>
              `${r.supplierName}${r.groupLabel ? ` (${r.groupLabel})` : ''}: ${r.contactName ?? 'no contact named'} · ${r.phone ?? 'no phone on file'} · reply-by ${fmtDayMonth(r.replyBy)}`
          )
          .join('\n'),
        enquiryId,
      })
      return { taskId: task.id, title: task.title, enquiryId }
    })
    revalidatePath('/tasks')
    return out
  },
  audit: (_input, out) => ({
    subjectType: 'task',
    subjectId: out.taskId,
    enquiryId: out.enquiryId,
    kind: 'status',
    field: 'task',
    after: { title: out.title },
  }),
})

export const markPlanStepAction = defineAction({
  name: 'tenders.plan_step',
  schema: z.object({
    enquiryRef: ref,
    key: z.enum(['compare_and_price', 'internal_review']),
    done: z.boolean(),
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const out = await ctx.withTx(async (tx) => {
      const enquiryId = await enquiryOf(tx, input.enquiryRef)
      const t = await tx.tender.findUnique({ where: { enquiryId }, select: { id: true } })
      if (!t) throw new SafeError('This enquiry is not a tender.')
      await markPlanStepDone(tx, t.id, input.key, input.done, new Date())
      return { enquiryId }
    })
    paths(input.enquiryRef)
    return out
  },
  audit: (input, out) => ({
    subjectType: 'enquiry',
    subjectId: out.enquiryId,
    enquiryId: out.enquiryId,
    kind: 'status',
    field: `tender.plan.${input.key}`,
    after: input.done ? 'done' : 'open',
  }),
})

export const tenderFormAction = defineAction({
  name: 'tenders.form',
  schema: z.object({ enquiryRef: ref }),
  roles: ['owner', 'helper'],
  readOnlySafe: true,
  handler: async (input) => {
    const f = await tenderForm(input.enquiryRef)
    if (!f) throw new SafeError('That enquiry is not here.')
    return f
  },
})
