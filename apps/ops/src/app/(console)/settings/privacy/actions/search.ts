'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { emitEventOrThrow } from '../../../../../inngest/emit'
import { defineAction } from '../../../../../lib/define-action'
import { SEARCH_REINDEX_REQUESTED } from '../../../../../server/search/reindex'

/** Settings › Data (S31-T01): the Owner asks for a full rebuild of the search index; the job does it in batches. */
export const rebuildSearchIndexAction = defineAction({
  name: 'search.reindex',
  schema: z.object({}),
  roles: ['owner'],
  handler: async (_input, ctx) => {
    await emitEventOrThrow({
      name: SEARCH_REINDEX_REQUESTED,
      id: `search-reindex:${ctx.requestId}`,
      data: { requestedById: ctx.user.id },
    })
    revalidatePath('/settings/privacy')
    return { requested: true }
  },
  audit: (_i, _o, { user }) => ({
    subjectType: 'settings',
    subjectId: user.id,
    kind: 'settings',
    field: 'search.reindex',
    after: 'requested',
  }),
})
