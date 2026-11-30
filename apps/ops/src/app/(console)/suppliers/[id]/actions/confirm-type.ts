'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../lib/define-action'
import { confirmSupplierType } from '../../../../../server/directory/confirm-type'

/** Board 126 (S13-T06): a person confirms the type the Assistant guessed for a supplier found by research. */
export const confirmTypeAction = defineAction({
  name: 'directory.supplier.confirm_type',
  schema: z.object({ supplierId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    await confirmSupplierType(input.supplierId, ctx.user.id)
    revalidatePath(`/suppliers/${input.supplierId}`)
    return { confirmed: true }
  },
})
