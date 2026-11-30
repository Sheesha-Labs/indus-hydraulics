'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { changeEnquiryLines } from '../../../../../../server/enquiry/lines'

/**
 * Changing an enquiry's lines after RFQs went out (S14-T03): a quantity, a spec note, a dropped line, a line added
 * to a trade group. The change is tracked and the suppliers it affects get an RFQ update card in Review (board 139).
 * (decision) The Lines tab that calls this is S09's board 164, not built yet.
 */
const qty = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,4})?$/, 'Use a quantity such as 30 or 2.5.')

const edit = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('change_quantity'), lineId: z.uuid(), qty }),
  z.object({
    kind: z.literal('spec_update'),
    lineId: z.uuid(),
    specNotes: z.string().trim().min(1).max(2_000),
  }),
  z.object({ kind: z.literal('drop_lines'), lineId: z.uuid() }),
  z.object({
    kind: z.literal('add_lines'),
    tradeGroupId: z.uuid(),
    description: z.string().trim().min(2).max(500),
    qty,
    uom: z.string().trim().min(1).max(12),
  }),
])

export const changeLinesAction = defineAction({
  name: 'enquiry.lines.change',
  schema: z.object({
    enquiryId: z.uuid(),
    enquiryRef: z.string().min(1).max(40),
    edits: z.array(edit).min(1).max(50),
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const out = await changeEnquiryLines({
      enquiryId: input.enquiryId,
      edits: input.edits,
      actor: { kind: 'user', id: ctx.user.id },
      cause: { type: 'enquiry', id: input.enquiryId },
    })
    revalidatePath(`/enquiries/${input.enquiryRef}`, 'layout')
    return { changed: out.changes.length }
  },
})
