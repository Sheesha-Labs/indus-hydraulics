'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { CALLBACK_OUTCOMES } from '@indus/ops-core'
import { defineAction } from '../../../../lib/define-action'
import {
  closeCallback,
  convertToEnquiry,
  convertToLead,
  logCallOutcome,
  markCallbackSpam,
  markCalling,
} from '../../../../server/intake/callbacks'

/**
 * Board 234 (S19-T04): the call-back queue's actions. Owner and Helper. Every status change goes through the
 * ops-core machine inside the service and is tracked; logging any outcome stops the alerts.
 */
const id = z.uuid()
const refresh = () => {
  revalidatePath('/callbacks')
  revalidatePath('/today')
}

export const markCallingAction = defineAction({
  name: 'callbacks.calling',
  schema: z.object({ id }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await markCalling(i.id, { id: ctx.user.id })
    refresh()
    return { id: i.id }
  },
})

export const logCallAction = defineAction({
  name: 'callbacks.log_call',
  schema: z
    .object({
      id,
      outcome: z.enum(CALLBACK_OUTCOMES),
      note: z.string().trim().max(4_000, 'Keep the note under 4,000 characters.'),
      convert: z.enum(['none', 'lead', 'enquiry']),
      interest: z.string().trim().max(500).optional(),
    })
    .refine((v) => v.convert === 'none' || v.outcome === 'spoke', {
      message: 'Only a call that reached them becomes a lead or an enquiry.',
      path: ['convert'],
    }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const by = { id: ctx.user.id }
    const r = await logCallOutcome({ id: i.id, outcome: i.outcome, note: i.note }, by)
    let became: string | null = null
    if (i.convert === 'lead')
      became = (
        await convertToLead({ id: i.id, interest: i.interest || i.note.split('\n')[0] || '' }, by)
      ).ref
    if (i.convert === 'enquiry') became = (await convertToEnquiry({ id: i.id }, by)).ref
    refresh()
    return { status: r.status, became }
  },
})

export const closeCallbackAction = defineAction({
  name: 'callbacks.close',
  schema: z.object({ id, spam: z.boolean() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await (i.spam ? markCallbackSpam : closeCallback)(i.id, { id: ctx.user.id })
    refresh()
    return { id: i.id }
  },
})
