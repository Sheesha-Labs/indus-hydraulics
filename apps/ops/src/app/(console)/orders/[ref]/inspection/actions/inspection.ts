'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { CERTIFICATE_KINDS } from '@indus/ops-core'
import { defineAction } from '../../../../../../lib/define-action'
import {
  addItpItem,
  bookInspection,
  recordCertificate,
  recordInspectionDecision,
  recordItpResult,
  setCheckNotApplicable,
} from '../../../../../../server/orders/inspection'

/** Board 42 (S25-T02): book, record ITP results and certificates, and decide. */
const ref = z.string().regex(/^SO-\d{4,}(?:-[A-Z])?$/)
const done = (orderRef: string) => revalidatePath(`/orders/${orderRef}/inspection`)

export const bookInspectionAction = defineAction({
  name: 'inspection.book',
  schema: z.object({
    orderRef: ref,
    supplierPoId: z.uuid(),
    location: z.string().trim().min(2).max(200),
    scheduledAt: z.iso.date(),
    inspectorKind: z.enum(['client_tpi', 'third_party', 'indus', 'supplier_self']),
    inspectorName: z.string().trim().max(200).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    const id = await bookInspection(ctx.user, i)
    done(orderRef)
    return { id }
  },
})

export const addItpItemAction = defineAction({
  name: 'inspection.itp_item',
  schema: z.object({
    orderRef: ref,
    inspectionId: z.uuid(),
    name: z.string().trim().min(2).max(200),
    pointType: z.enum(['review', 'witness', 'hold_point']),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await addItpItem(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const itpResultAction = defineAction({
  name: 'inspection.itp_result',
  schema: z.object({
    orderRef: ref,
    itemId: z.uuid(),
    result: z.enum(['open', 'pass', 'fail', 'not_applicable']),
    note: z.string().trim().max(500).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await recordItpResult(ctx.user, i)
    done(orderRef)
    return null
  },
})

export const certificateAction = defineAction({
  name: 'inspection.certificate',
  schema: z.object({
    orderRef: ref,
    inspectionId: z.uuid(),
    kind: z.enum(CERTIFICATE_KINDS),
    number: z.string().trim().max(100).nullable(),
    standard: z.string().trim().max(100).nullable(),
    heats: z.array(z.string().trim().min(1).max(40)).max(50),
    linePosition: z.number().int().positive().nullable(),
    setsCovered: z.number().int().nonnegative().nullable(),
    grade: z.string().trim().max(60).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    const out = await recordCertificate(ctx.user, i)
    done(orderRef)
    return out
  },
})

export const checkNotApplicableAction = defineAction({
  name: 'inspection.check_na',
  schema: z.object({ orderRef: ref, checkId: z.uuid(), notApplicable: z.boolean() }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    await setCheckNotApplicable(ctx.user, i)
    done(orderRef)
    return null
  },
})

/**
 * Release and hold: Owner or Helper. Release with an exception: the Owner alone (also the trigger). A repeat is
 * refused by the machine ("It is already Released"), so the decision needs no idempotency row.
 */
export const decisionAction = defineAction({
  name: 'inspection.decision',
  schema: z.object({
    orderRef: ref,
    inspectionId: z.uuid(),
    decision: z.enum(['release', 'release_with_exception', 'hold']),
    reason: z.string().trim().max(500).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async ({ orderRef, ...i }, ctx) => {
    const status = await recordInspectionDecision(ctx.user, i)
    done(orderRef)
    return { status }
  },
})
