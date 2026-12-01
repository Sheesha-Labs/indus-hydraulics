'use server'

import { revalidatePath } from 'next/cache'
// Registers every Assistant action, so a request from here (#18 after a confirm, #7 for a deviation) finds it.
import '../../../../../../server/assistant/actions'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  askClientAboutDeviations,
  setDeviationStatus,
} from '../../../../../../server/quotes/deviations'

/** Board 150 (S16-T04): a deviation's status (decided by the person), and "Ask client" through #7. */
const ref = z.string().min(1).max(40)

export const setDeviationStatusAction = defineAction({
  name: 'deviations.set_status',
  schema: z.object({
    enquiryRef: ref,
    id: z.uuid(),
    status: z.enum(['accepted', 'ask_client', 'excluded', 'no_deviation']),
    printText: z.string().trim().max(300).optional(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await setDeviationStatus(
      { ref: i.enquiryRef, id: i.id, status: i.status, printText: i.printText ?? null },
      { id: ctx.user.id }
    )
    revalidatePath(`/enquiries/${i.enquiryRef}/deviations`)
    return null
  },
})

export const askClientAction = defineAction({
  name: 'deviations.ask_client',
  schema: z.object({ enquiryRef: ref, ids: z.array(z.uuid()).min(1).max(50) }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const r = await askClientAboutDeviations({ ref: i.enquiryRef, ids: i.ids }, { id: ctx.user.id })
    revalidatePath(`/enquiries/${i.enquiryRef}/deviations`)
    return r
  },
})
