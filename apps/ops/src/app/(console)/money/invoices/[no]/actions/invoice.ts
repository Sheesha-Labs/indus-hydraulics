'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  absorbOrWriteOff,
  clearCreditHold,
  markDisputed,
  resolveDispute,
} from '../../../../../../server/money/invoice-lifecycle'

/** Board 203 (S27-T03): dispute and resolve (Owner or Helper); absorb, write-off and clearing a hold are the Owner's. */
const no = z.string().regex(/^INV\d{3,7}(?:-\d{2})?$/)
const done = (n: string) => revalidatePath(`/money/invoices/${n}`)

export const disputeAction = defineAction({
  name: 'invoices.dispute',
  schema: z.object({ no, invoiceId: z.uuid(), reason: z.string().trim().min(3).max(500) }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await markDisputed(ctx.user, i)
    done(i.no)
    return null
  },
})

export const resolveDisputeAction = defineAction({
  name: 'invoices.resolve_dispute',
  schema: z.object({ no, invoiceId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await resolveDispute(ctx.user, i.invoiceId)
    done(i.no)
    return null
  },
})

export const absorbAction = defineAction({
  name: 'invoices.absorb',
  schema: z.object({
    no,
    invoiceId: z.uuid(),
    what: z.enum(['absorb', 'write_off']),
    reason: z.string().trim().max(500).nullish(),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const out = await absorbOrWriteOff(ctx.user, i)
    done(i.no)
    return out
  },
})

export const clearHoldAction = defineAction({
  name: 'invoices.clear_hold',
  schema: z.object({ no, clientId: z.uuid(), reason: z.string().trim().min(3).max(300) }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await clearCreditHold(ctx.user, i)
    done(i.no)
    return null
  },
})
