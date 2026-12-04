'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../lib/define-action'
import {
  decidePair,
  mergePartHistory,
  overrideWebsitePair,
  undoMerge,
} from '../../../../../server/parts/equivalents'

/** Board 165 (S29-T04): decide a pair, override a website pair, merge spelling variants (Owner) and undo. */
const relation = z.enum(['equivalent', 'alternative', 'not_equivalent'])
const done = () => {
  revalidatePath('/parts/equivalents')
  revalidatePath('/parts')
}

export const decidePairAction = defineAction({
  name: 'parts.equivalents.decide',
  schema: z.object({
    id: z.uuid(),
    relation: relation.nullable(),
    reason: z.string().trim().max(300).nullable(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await decidePair(ctx.user, i)
    done()
    return null
  },
})

export const overridePairAction = defineAction({
  name: 'parts.equivalents.override',
  schema: z.object({ partAId: z.uuid(), partBId: z.uuid(), relation }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await overrideWebsitePair(ctx.user, i)
    done()
    return null
  },
})

export const mergePartsAction = defineAction({
  name: 'parts.equivalents.merge',
  schema: z.object({ survivorId: z.uuid(), mergedId: z.uuid() }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await mergePartHistory(ctx.user, i)
    done()
    return null
  },
})

export const undoMergeAction = defineAction({
  name: 'parts.equivalents.undo_merge',
  schema: z.object({ mergedId: z.uuid() }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    await undoMerge(ctx.user, i.mergedId)
    done()
    return null
  },
})
