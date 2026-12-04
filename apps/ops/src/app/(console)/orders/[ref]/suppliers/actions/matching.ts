'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { recordSupplierAck, resolveMatchIssue } from '../../../../../../server/orders/matching'

/** Board 71 (S24-T05): record a supplier's acknowledgement or proforma, and decide a difference. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const num = z.number().nonnegative().max(1e10).nullable()

export const recordAckAction = defineAction({
  name: 'matching.record',
  schema: z.object({
    orderRef: ref,
    poId: z.uuid(),
    kind: z.enum(['acknowledgement', 'proforma']),
    ref: z.string().trim().min(1).max(120),
    date: z.iso.date().nullable(),
    incoterm: z.string().trim().max(60).nullable(),
    charges: z.partialRecord(
      z.enum(['packing', 'freight', 'documentation', 'bank', 'other']),
      z.number().nonnegative()
    ),
    lines: z
      .array(
        z.object({
          position: z.number().int().min(1),
          description: z.string().trim().max(400).nullable(),
          qty: num,
          unitPrice: num,
          readyDate: z.iso.date().nullable(),
        })
      )
      .max(300),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const gate = await recordSupplierAck(ctx.user, i)
    revalidatePath(`/orders/${i.orderRef}/suppliers`)
    return gate
  },
})

export const resolveIssueAction = defineAction({
  name: 'matching.resolve',
  schema: z.object({
    orderRef: ref,
    issueId: z.uuid(),
    option: z.enum(['accept', 'ask_supplier_to_correct', 'ask_client_to_accept']),
    reason: z.string().trim().max(300).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const gate = await resolveMatchIssue(ctx.user, i)
    revalidatePath(`/orders/${i.orderRef}/suppliers`)
    return gate
  },
})
