'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { prepareDuePayments } from '../../../../../../server/money/prepare-due'

/**
 * Board 70 (S27-T04): "Prepare payments" — the same prepare step the Assistant runs (#32 is Never past it): the
 * payments the PO's terms plan, met triggers recorded, the checks re-run. Approving and paying stay on board 204.
 */
export const preparePoPaymentsAction = defineAction({
  name: 'payments.prepare_po',
  schema: z.object({ orderRef: z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/), poId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const r = await prepareDuePayments(i.poId, {
      kind: 'user',
      id: ctx.user.id,
      role: ctx.user.role,
    })
    revalidatePath(`/orders/${i.orderRef}/suppliers`)
    revalidatePath('/money')
    return { gateOpen: r.gateOpen, prepared: r.prepared.length, triggersMet: r.triggersMet }
  },
})
