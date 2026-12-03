'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import {
  applyClientRevision,
  recordClientRevision,
} from '../../../../../../server/enquiry/revision/service'
import { draftRevision } from '../../../../../../server/enquiry/revision/ready'
import { updateRevisionSettings } from '../../../../../../server/quotation/revise'

/**
 * Board 24 (S23-T01) and board 159 (S23-T02): record a client's revision, apply it once, and draft a revision of a
 * sent quotation by hand (a discount, an alternative). The Owner or a Helper; sending stays the Owner's (#20).
 */
const ref = z.string().regex(/^ENQ-\d{4}-\d{4,}$/)
const qty = z.number().positive().max(1e9)

export const recordRevisionAction = defineAction({
  name: 'revision.record',
  schema: z.object({
    enquiryRef: ref,
    enquiryId: z.uuid(),
    note: z.string().trim().max(600).nullable(),
    lines: z
      .array(
        z.object({
          lineId: z.uuid().nullable(),
          description: z.string().trim().min(1).max(400),
          clientPartNo: z.string().trim().max(120).nullable(),
          qty,
          uom: z.string().trim().min(1).max(20),
          specNotes: z.string().trim().max(600).nullable(),
          tradeGroupId: z.uuid().nullable(),
        })
      )
      .min(1)
      .max(500),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await recordClientRevision(ctx.user, {
      enquiryId: i.enquiryId,
      note: i.note,
      revised: i.lines.map((l) => ({
        lineId: l.lineId,
        description: l.description,
        clientPartNo: l.clientPartNo,
        qty: l.qty,
        uom: l.uom,
        specNotes: l.specNotes,
        tradeGroupId: l.tradeGroupId,
      })),
    })
    revalidatePath(`/enquiries/${i.enquiryRef}/quotation`)
    return out
  },
})

export const applyRevisionAction = defineAction({
  name: 'revision.apply',
  schema: z.object({ enquiryRef: ref, label: z.string().regex(/^R\d{1,3}$/) }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await applyClientRevision(ctx.user, { enquiryRef: i.enquiryRef, label: i.label })
    revalidatePath(`/enquiries/${i.enquiryRef}`, 'layout')
    return out
  },
})

const REASONS = [
  'discount',
  'quantities',
  'alternative',
  'price_to_follow_added',
  'correction',
  'client_revision',
  'other',
] as const

export const updateRevisionAction = defineAction({
  name: 'revision.settings',
  schema: z.object({
    enquiryRef: ref,
    quotationId: z.uuid(),
    rev: z.string().regex(/^R\d{1,2}$/),
    reason: z.enum(REASONS),
    note: z.string().trim().max(600).nullable(),
    printChangesNote: z.boolean(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await updateRevisionSettings(ctx.user, i)
    revalidatePath(`/enquiries/${i.enquiryRef}/quotation/${i.rev}`)
    return out
  },
})

export const draftRevisionAction = defineAction({
  name: 'revision.draft',
  schema: z.object({
    enquiryRef: ref,
    quotationId: z.uuid(),
    reason: z.enum(REASONS),
    note: z.string().trim().max(600).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await draftRevision(
      { quotationId: i.quotationId, reason: i.reason, note: i.note },
      ctx.user
    )
    revalidatePath(`/enquiries/${i.enquiryRef}`, 'layout')
    return out
  },
})
