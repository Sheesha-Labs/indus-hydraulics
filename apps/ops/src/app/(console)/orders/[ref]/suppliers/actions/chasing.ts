'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  chaseNow,
  recordReadyDate,
  recordStatusReply,
} from '../../../../../../server/orders/production'

/** Board 41 (S25-T01): record what the supplier wrote, a status reply, or send a chase (#29). */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)

export const recordReadyDateAction = defineAction({
  name: 'chasing.ready_date',
  schema: z.object({
    orderRef: ref,
    poId: z.uuid(),
    date: z.iso.date().nullable(),
    text: z.string().trim().max(500).nullable(),
    ready: z.boolean(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await recordReadyDate(ctx.user, i)
    revalidatePath(`/orders/${i.orderRef}/suppliers`)
    return out
  },
})

export const statusReplyAction = defineAction({
  name: 'chasing.status_reply',
  schema: z.object({ orderRef: ref, poId: z.uuid(), text: z.string().trim().min(3).max(500) }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await recordStatusReply(ctx.user, i.poId, i.text)
    revalidatePath(`/orders/${i.orderRef}/suppliers`)
    return null
  },
})

export const chaseNowAction = defineAction({
  name: 'chasing.chase',
  schema: z.object({ orderRef: ref, poId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await chaseNow(i.poId, ctx.user.id)
    revalidatePath(`/orders/${i.orderRef}/suppliers`)
    return null
  },
})
