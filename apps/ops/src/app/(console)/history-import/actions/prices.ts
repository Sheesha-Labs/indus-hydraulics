'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../lib/define-action'
import { mergePartsAsEquivalent } from '../../../../server/import/review'

/**
 * Board 120 (S20-T06): "Same part?" → Merge as equivalent (one part_equivalence row, source import) or Keep separate
 * (recorded on the candidate). A decimal or per-set reading is chosen through import.decide with the reading's value.
 */
export const mergeSamePartAction = defineAction({
  name: 'import.same_part',
  schema: z.object({
    jobId: z.uuid(),
    candidateId: z.uuid(),
    a: z.string().min(2).max(120),
    b: z.string().min(2).max(120),
    merge: z.boolean(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i) => {
    const r = await mergePartsAsEquivalent(i.candidateId, i.a, i.b, i.merge)
    revalidatePath(`/history-import/${i.jobId}/review/prices`)
    return r
  },
})
