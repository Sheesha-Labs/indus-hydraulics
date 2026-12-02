'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { updateVisitorTemplate, VISITOR_TEMPLATES } from '../../../../../../server/intake/settings'
import { getSetting } from '../../../../../../server/settings/get'
import { updateSetting } from '../../../../../../server/settings/update'

/**
 * Board 236 (S19-T05): the visitor emails and their sender. Owner only. A template edit keeps its merge fields
 * (unknown placeholders and typed phone numbers are refused) and goes back to awaiting sign-off.
 */
const PATH = '/settings/intake/visitor-emails'
const keys = VISITOR_TEMPLATES.map((t) => t.key) as [
  (typeof VISITOR_TEMPLATES)[number]['key'],
  ...(typeof VISITOR_TEMPLATES)[number]['key'][],
]

export const updateVisitorTemplateAction = defineAction({
  name: 'intake.update_visitor_template',
  schema: z.object({
    key: z.enum(keys),
    subject: z.string().max(200),
    body: z.string().max(4_000),
    expectedVersion: z.number().int().min(0),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const r = await updateVisitorTemplate(i, { id: ctx.user.id })
    revalidatePath(PATH)
    return r
  },
})

export const setVisitorSenderAction = defineAction({
  name: 'intake.set_visitor_sender',
  schema: z.object({
    mode: z.enum(['no_reply', 'sales']),
    expectedVersion: z.number().int().min(0),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const current = await getSetting('visitor.sender')
    if (current.mode !== i.mode)
      await updateSetting(
        'visitor.sender',
        { ...current, mode: i.mode },
        i.expectedVersion,
        ctx.user
      )
    revalidatePath(PATH)
    return { mode: i.mode }
  },
})
