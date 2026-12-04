'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../lib/define-action'
import {
  buildSuggestionPayload,
  declineSuggestion,
  sendSuggested,
  supplierHits,
} from '../../../../../server/parts/catalogue-suggest'

/** Board 166 (S29-T05): send the suggested parts to the website team (the Owner), decline one, preview a payload. */
export const sendSuggestionsAction = defineAction({
  name: 'parts.catalogue.send',
  schema: z.object({}),
  roles: ['owner'],
  handler: async (_i, ctx) => {
    const tally = await sendSuggested(ctx.user)
    revalidatePath('/parts/catalogue-suggestions')
    return tally
  },
})

export const declineSuggestionAction = defineAction({
  name: 'parts.catalogue.decline',
  schema: z.object({ id: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await declineSuggestion(ctx.user, i.id)
    revalidatePath('/parts/catalogue-suggestions')
    return null
  },
})

export const previewPayloadAction = defineAction({
  name: 'parts.catalogue.preview',
  schema: z.object({ id: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (i) => {
    const payload = await buildSuggestionPayload(i.id)
    const hits = await supplierHits(payload)
    return { json: JSON.stringify(payload, null, 2), supplierFree: hits.length === 0 }
  },
})
