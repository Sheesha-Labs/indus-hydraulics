'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  cancelAndReissueDocument,
  closeReissue,
  draftCorrectionEmail,
  undoReissue,
} from '../../../../../../server/documents/cancel-reissue'

/** Board 201 (S28-T07): cancel and reissue, undo inside 5 minutes, the correction email, close. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const done = (orderRef: string) => {
  revalidatePath(`/orders/${orderRef}/exceptions/reissue`)
  revalidatePath(`/orders/${orderRef}/documents`)
}

export const reissueAction = defineAction({
  name: 'exceptions.reissue.start',
  schema: z.object({
    orderRef: ref,
    documentId: z.uuid(),
    reason: z.enum([
      'wrong_price',
      'wrong_address',
      'wrong_quantity',
      'wrong_attachment',
      'client_request',
      'typo',
      'other',
    ]),
    note: z.string().trim().max(300).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    const r = await cancelAndReissueDocument(ctx.user, i)
    done(orderRef)
    return r
  },
})

export const undoReissueAction = defineAction({
  name: 'exceptions.reissue.undo',
  schema: z.object({ orderRef: ref, exceptionId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await undoReissue(ctx.user, i.exceptionId)
    done(i.orderRef)
    return null
  },
})

export const correctionEmailAction = defineAction({
  name: 'exceptions.reissue.email',
  schema: z.object({ orderRef: ref, exceptionId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await draftCorrectionEmail(ctx.user, i.exceptionId)
    done(i.orderRef)
    return null
  },
})

export const closeReissueAction = defineAction({
  name: 'exceptions.reissue.close',
  schema: z.object({ orderRef: ref, exceptionId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await closeReissue(ctx.user, i.exceptionId)
    done(i.orderRef)
    return null
  },
})
