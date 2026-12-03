'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../../lib/define-action'
import { saveCatalogueMatches } from '../../../../../../server/parts/catalogue-match'

/** Board 59 (S29-T06): save the line decisions in one transaction. */
export const saveMatchesAction = defineAction({
  name: 'parts.catalogue_match.save',
  schema: z.object({
    enquiryId: z.uuid(),
    decisions: z
      .array(
        z.object({
          lineId: z.uuid(),
          productId: z.string().min(1).max(64).nullable(),
          variantPartNo: z.string().max(80).nullable(),
          confidencePct: z.number().min(0).max(100).nullable(),
          method: z.enum(['mpn_exact', 'variant_exact', 'cross_ref', 'trigram', 'manual', 'none']),
          status: z.enum(['matched', 'to_check', 'no_match', 'rejected']),
          suggestAnyway: z.boolean().optional(),
        })
      )
      .min(1)
      .max(500),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const n = await saveCatalogueMatches(ctx.user, i)
    revalidatePath(`/parts/catalogue-match/${i.enquiryId}`)
    revalidatePath('/parts/catalogue-suggestions')
    return { saved: n }
  },
})
