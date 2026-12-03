'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../lib/define-action'
import { addPartNote, updatePart } from '../../../../../server/parts/part-notes'

/** Board 163 (S29-T02): a note on the part; its description and brand (optimistic on updatedAt). */
export const addPartNoteAction = defineAction({
  name: 'parts.note',
  schema: z.object({ partId: z.uuid(), text: z.string().trim().min(2).max(500) }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await addPartNote(ctx.user, i)
    revalidatePath(`/parts/${i.partId}`)
    return null
  },
})

export const updatePartAction = defineAction({
  name: 'parts.update',
  schema: z.object({
    partId: z.uuid(),
    description: z.string().trim().max(500).nullable(),
    brand: z.string().trim().max(80),
    updatedAt: z.iso.datetime(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await updatePart(ctx.user, i)
    revalidatePath(`/parts/${i.partId}`)
    return null
  },
})
