'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  approveSupplierPayment,
  copyInstruction,
  markSupplierPaymentPaid,
  refreshChecks,
} from '../../../../../../server/money/payments'

/** Board 204 (S27-T04): approve and mark paid are the Owner's alone (roles, the machine and the trigger). */
const done = (id: string) => revalidatePath(`/money/payments/${id}`)

export const refreshPaymentAction = defineAction({
  name: 'payments.refresh',
  schema: z.object({ paymentId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const status = await refreshChecks(
      { kind: 'user', id: ctx.user.id, role: ctx.user.role },
      i.paymentId
    )
    done(i.paymentId)
    return { status }
  },
})

export const approvePaymentAction = defineAction({
  name: 'payments.approve',
  schema: z.object({ paymentId: z.uuid() }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await approveSupplierPayment(ctx.user, i.paymentId)
    done(i.paymentId)
    return null
  },
})

export const markPaidAction = defineAction({
  name: 'payments.mark_paid',
  schema: z.object({
    paymentId: z.uuid(),
    bankReference: z.string().trim().min(3).max(80),
    paidOn: z.iso.date(),
  }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await markSupplierPaymentPaid(ctx.user, i)
    done(i.paymentId)
    return null
  },
})

export const copyInstructionAction = defineAction({
  name: 'payments.copy_instruction',
  schema: z.object({ paymentId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => ({ text: await copyInstruction(ctx.user, i.paymentId) }),
})
