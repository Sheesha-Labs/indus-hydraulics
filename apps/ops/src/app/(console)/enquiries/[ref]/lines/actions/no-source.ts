'use server'

import { revalidatePath } from 'next/cache'
// Registers every Assistant action, so #7 and the regret card can be requested from here.
import '../../../../../../server/assistant/actions'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { applyNoSourceWayOut } from '../../../../../../server/enquiry/no-source'

/** Board 169 (S16-T05): a way out for a line with no source. Not quoted and Regret are the Owner's. */
export const applyWayOutAction = defineAction({
  name: 'lines.no_source_way_out',
  schema: z.object({
    enquiryRef: z.string().min(1).max(40),
    lineId: z.uuid(),
    option: z.enum(['ask_client', 'not_quoted', 'regret']),
    reason: z.string().trim().max(200).optional(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const r = await applyNoSourceWayOut(
      { ref: i.enquiryRef, lineId: i.lineId, option: i.option, reason: i.reason ?? null },
      { id: ctx.user.id, role: ctx.user.role }
    )
    revalidatePath(`/enquiries/${i.enquiryRef}`, 'layout')
    return r
  },
})
