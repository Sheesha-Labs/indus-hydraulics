'use server'

import { revalidatePath } from 'next/cache'
// Registers every Assistant action, so a request from here (#18 after a confirm, #7 for a deviation) finds it.
import '../../../../../../server/assistant/actions'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { computeLandedForEnquiry } from '../../../../../../server/quotes/landed'
import {
  acceptPick,
  keepRevised,
  pickCell,
  selectScenario,
} from '../../../../../../server/quotes/selection'

/**
 * Board 148 picks (S16-T02). A Helper may pick (pricing stays the Owner's in S17). Each server function runs its
 * own transaction and keeps every earlier pick as history; the idempotency key is the line, the quote line and the
 * page's version, so a double click writes one row.
 */
const ref = z.string().min(1).max(40)

function refresh(enquiryRef: string) {
  revalidatePath(`/enquiries/${enquiryRef}/compare`)
  revalidatePath(`/enquiries/${enquiryRef}`, 'layout')
}

export const pickCellAction = defineAction({
  name: 'compare.pick_cell',
  schema: z.object({
    enquiryRef: ref,
    enquiryLineId: z.uuid(),
    supplierQuoteLineId: z.uuid(),
    reason: z.string().trim().min(3, 'Say why you pick this source.').max(200),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await pickCell(i, { id: ctx.user.id, initials: ctx.user.initials })
    refresh(i.enquiryRef)
    return null
  },
})

export const selectScenarioAction = defineAction({
  name: 'compare.select_scenario',
  schema: z.object({
    enquiryRef: ref,
    scenario: z.enum(['lowest_landed', 'fewest_suppliers', 'fastest', 'assistant_pick']),
    replaceOverrides: z.boolean().default(false),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const r = await selectScenario(
      { ref: i.enquiryRef, scenario: i.scenario, replaceOverrides: i.replaceOverrides },
      { id: ctx.user.id, initials: ctx.user.initials }
    )
    refresh(i.enquiryRef)
    return r
  },
})

export const acceptPickAction = defineAction({
  name: 'compare.accept_pick',
  schema: z.object({ enquiryRef: ref, enquiryLineId: z.uuid(), supplierQuoteLineId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await acceptPick(
      {
        ref: i.enquiryRef,
        enquiryLineId: i.enquiryLineId,
        supplierQuoteLineId: i.supplierQuoteLineId,
      },
      { id: ctx.user.id, initials: ctx.user.initials }
    )
    refresh(i.enquiryRef)
    return null
  },
})

/** Lands every confirmed quote again (after a missed landing, or new rate cards). Unchanged inputs write nothing. */
export const recomputeLandedAction = defineAction({
  name: 'compare.recompute_landed',
  schema: z.object({ enquiryRef: ref, enquiryId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i) => {
    const written = await computeLandedForEnquiry(i.enquiryId)
    refresh(i.enquiryRef)
    return { written }
  },
})

/** Board 153 "Keep v2" on a pick whose quote the supplier revised. */
export const keepRevisedAction = defineAction({
  name: 'compare.keep_revised',
  schema: z.object({ enquiryRef: ref, enquiryLineId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await keepRevised(
      { ref: i.enquiryRef, enquiryLineId: i.enquiryLineId },
      { id: ctx.user.id, initials: ctx.user.initials }
    )
    refresh(i.enquiryRef)
    return null
  },
})
