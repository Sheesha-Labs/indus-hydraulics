'use server'

import { canonicalise, searchParamsSchema, toSearchQuery } from '@indus/ops-core'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction, SafeError } from '../../../../lib/define-action'

/**
 * Saved searches (S31-T03, board 209): per person. A saved search stores the canonical parameters and the URL it
 * reopens; re-running it never asks the model again.
 */
const PATH = '/search'

export const saveSearchAction = defineAction({
  name: 'search.save',
  schema: z.object({
    name: z.string().trim().min(1, 'Name it').max(80),
    params: searchParamsSchema,
  }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) =>
    ctx.withTx(async (tx) => {
      const count = await tx.savedSearch.count({ where: { userId: ctx.user.id } })
      if (count >= 30) throw new SafeError('Thirty saved searches is the limit. Delete one first.')
      const params = { ...input.params, cursor: undefined }
      const row = await tx.savedSearch.create({
        data: {
          userId: ctx.user.id,
          name: input.name,
          queryText: input.params.q || input.name,
          structured: { params: JSON.parse(canonicalise(params)), query: toSearchQuery(params) },
          position: count,
        },
        select: { id: true },
      })
      revalidatePath(PATH)
      return row
    }),
})

export const renameSavedSearchAction = defineAction({
  name: 'search.rename',
  schema: z.object({ id: z.uuid(), name: z.string().trim().min(1, 'Name it').max(80) }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    const { count } = await ctx.withTx((tx) =>
      tx.savedSearch.updateMany({
        where: { id: input.id, userId: ctx.user.id },
        data: { name: input.name },
      })
    )
    if (count === 0) throw new SafeError('That saved search is not here.')
    revalidatePath(PATH)
    return { id: input.id }
  },
})

export const deleteSavedSearchAction = defineAction({
  name: 'search.delete',
  schema: z.object({ id: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    await ctx.withTx((tx) =>
      tx.savedSearch.deleteMany({ where: { id: input.id, userId: ctx.user.id } })
    )
    revalidatePath(PATH)
    return { id: input.id }
  },
})

/** The person's order, top first (Move up / Move down, the keyboard alternative to dragging). */
export const reorderSavedSearchesAction = defineAction({
  name: 'search.reorder',
  schema: z.object({ ids: z.array(z.uuid()).min(1).max(30) }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    await ctx.withTx(async (tx) => {
      for (const [position, id] of input.ids.entries())
        await tx.savedSearch.updateMany({ where: { id, userId: ctx.user.id }, data: { position } })
    })
    revalidatePath(PATH)
    return { ok: true }
  },
})
