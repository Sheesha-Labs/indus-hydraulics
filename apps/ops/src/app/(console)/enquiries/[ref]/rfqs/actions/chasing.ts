'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction, SafeError } from '../../../../../../lib/define-action'
import type { OpsUser } from '../../../../../../lib/access-core'
import {
  approve,
  batchApprove,
  DecisionError,
  type Decider,
} from '../../../../../../server/assistant/decisions'
import { assertChaserCards } from '../../../../../../server/sourcing/chasers'

/**
 * Board 138 · Chasing (S14-T02). Approve n chasers from the Chasing view (chaser cards only, 50 at most; each decided
 * on its own with its own undo window), and the Owner's choice on an escalation card (call, try another contact,
 * drop and ask another). The decisions service writes the audit trail and refuses what a Helper may not decide.
 */
const decider = (u: OpsUser): Decider => ({
  id: u.id,
  initials: u.initials,
  role: u.role,
  canSendSupplierMail: u.canSendSupplierMail,
  canSeeMargins: u.canSeeMargins,
})

const refresh = (enquiryRef: string) => {
  revalidatePath(`/enquiries/${enquiryRef}/rfqs`, 'layout')
  revalidatePath('/review')
  revalidatePath('/today')
}

const card = { actionId: z.uuid(), version: z.number().int().min(0) }

export const approveChasersAction = defineAction({
  name: 'rfq.chasers.approve',
  schema: z.object({
    enquiryRef: z.string().min(1).max(40),
    items: z.array(z.object(card)).min(1).max(50),
  }),
  roles: ['owner', 'helper'],
  flags: ['canSendSupplierMail'],
  handler: async (input, ctx) => {
    await assertChaserCards(input.items.map((i) => i.actionId))
    const results = await batchApprove(input.items, decider(ctx.user))
    refresh(input.enquiryRef)
    return { approved: results.filter((r) => r.ok).length, results }
  },
})

export const resolveEscalationAction = defineAction({
  name: 'rfq.escalation.resolve',
  schema: z.object({
    enquiryRef: z.string().min(1).max(40),
    ...card,
    option: z.enum(['call', 'other_contact', 'drop']),
  }),
  roles: ['owner'],
  handler: async (input, ctx) => {
    const out = await approve(
      { actionId: input.actionId, version: input.version, optionValue: input.option },
      decider(ctx.user)
    ).catch((e: unknown) => {
      if (e instanceof DecisionError) throw new SafeError(e.message)
      throw e
    })
    refresh(input.enquiryRef)
    return { state: out.state }
  },
})
