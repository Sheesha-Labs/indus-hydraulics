'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { $Enums } from '@indus/ops-db'
import { defineAction } from '../../lib/define-action'
import { overrideIdentifierCheck } from '../../server/identity/override'

/**
 * "Override with a reason" on a model-only identifier finding (S12-T01b, ADR-13): the Owner only, reason ≥ 10
 * characters, recorded on the run and in the activity trail. Deterministic findings are refused by the service.
 */
export const overrideIdentifierCheckAction = defineAction({
  name: 'identity.override',
  schema: z.object({
    runId: z.uuid(),
    reason: z.string().trim().min(10, 'Say why in at least ten characters.').max(500),
  }),
  roles: ['owner'],
  handler: async (input, ctx) => {
    const out = await ctx.withTx((tx) => overrideIdentifierCheck(tx, input, ctx.user))
    if (out.enquiryId) revalidatePath('/enquiries', 'layout')
    revalidatePath('/review')
    return out
  },
  audit: (input, out) => ({
    subjectType: (out.subjectType ?? 'enquiry') as $Enums.RecordType,
    subjectId: out.subjectId ?? out.enquiryId ?? out.runId,
    ...(out.enquiryId ? { enquiryId: out.enquiryId } : {}),
    kind: 'decision',
    field: 'identifier_check_override',
    after: { runId: input.runId, reason: input.reason },
    note: `Identifier check overridden: ${input.reason}`,
  }),
})
