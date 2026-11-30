'use server'

import { RESEARCH_REGIONS } from '@indus/ops-core'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { emitEventOrThrow } from '../../../../../../../../inngest/emit'
import { defineAction } from '../../../../../../../../lib/define-action'
import {
  extendResearchCap,
  resumeResearchRun,
  stopResearchRun,
} from '../../../../../../../../server/sourcing/research'

/**
 * Board 123 and the 127 states (S13-T04): Stop takes effect before the next model turn; Resume re-queues from a
 * region; "Allow USD 3 more" is the Owner's alone (checked here by role and again in the service).
 */
const base = z.object({ runId: z.uuid(), enquiryRef: z.string().min(1).max(40) })
const path = (ref: string, runId: string) => `/enquiries/${ref}/suppliers/research/${runId}`

export const stopRunAction = defineAction({
  name: 'sourcing.research.stop',
  schema: base,
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    await stopResearchRun(input.runId, ctx.user.id)
    revalidatePath(path(input.enquiryRef, input.runId))
    return { stopped: true }
  },
})

export const resumeRunAction = defineAction({
  name: 'sourcing.research.resume',
  schema: base.extend({ fromRegion: z.enum(RESEARCH_REGIONS) }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    await resumeResearchRun(input.runId, input.fromRegion, ctx.user.id, (e) => emitEventOrThrow(e))
    revalidatePath(path(input.enquiryRef, input.runId))
    return { resumed: true }
  },
})

export const extendCapAction = defineAction({
  name: 'sourcing.research.extend_cap',
  schema: base.extend({ reason: z.string().trim().max(300).nullable().default(null) }),
  roles: ['owner'],
  handler: async (input, ctx) => {
    const r = await extendResearchCap(
      input.runId,
      { id: ctx.user.id, role: ctx.user.role },
      input.reason,
      (e) => emitEventOrThrow(e)
    )
    revalidatePath(path(input.enquiryRef, input.runId))
    return r
  },
})
