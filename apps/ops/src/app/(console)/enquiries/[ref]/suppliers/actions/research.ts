'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { emitEventOrThrow } from '../../../../../../inngest/emit'
import { defineAction } from '../../../../../../lib/define-action'
import { requestAction } from '../../../../../../server/assistant/request'
import { startResearchRun } from '../../../../../../server/sourcing/research'
import { groupLineNumbers } from '../../../../../../server/sourcing/research-candidates'
import '../../../../../../server/assistant/actions'

/**
 * Board 122 (S13-T03). "Find suppliers": a person's click is the approval; the run starts for the chosen groups
 * and the page moves to the run (board 123). "Ask client for nameplate": asks action #7 for the group's lines only
 * (a Draft and ask card in Review), so only those lines wait.
 */
export const startResearchAction = defineAction({
  name: 'sourcing.research.start',
  schema: z.object({
    enquiryId: z.uuid(),
    enquiryRef: z.string().min(1).max(40),
    groupIds: z.array(z.uuid()).min(1).max(20),
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const { runId } = await startResearchRun({
      enquiryId: input.enquiryId,
      groupIds: input.groupIds,
      startedById: ctx.user.id,
      emit: (e) => emitEventOrThrow(e),
    })
    revalidatePath(`/enquiries/${input.enquiryRef}/suppliers`)
    return { runId }
  },
})

export const askNameplateAction = defineAction({
  name: 'sourcing.research.ask_nameplate',
  schema: z.object({
    enquiryId: z.uuid(),
    enquiryRef: z.string().min(1).max(40),
    groupId: z.uuid(),
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const g = await groupLineNumbers(input.enquiryId, input.groupId)
    const nos = g.nos
    await requestAction({
      actionKey: 'ask_client_questions',
      subjectType: 'enquiry',
      subjectId: input.enquiryId,
      enquiryId: input.enquiryId,
      trigger: 'person',
      origin: 'live',
      sourceVersion: `nameplate:${input.groupId}:${nos.join('.')}`,
      requestedById: ctx.user.id,
      hint: `Ask for a nameplate photo or a drawing for line${nos.length === 1 ? '' : 's'} ${nos.join(', ')} (${g.name}); only these lines wait.`,
    })
    revalidatePath(`/enquiries/${input.enquiryRef}/suppliers`)
    return { lines: nos.length }
  },
})
