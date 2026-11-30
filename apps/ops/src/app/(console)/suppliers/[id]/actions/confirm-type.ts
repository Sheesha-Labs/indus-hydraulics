'use server'

import { opsDb } from '@indus/ops-db'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../lib/define-action'
import { writeTracked } from '../../../../../server/assistant/write-tracked'

/** Board 126 (S13-T06): a person confirms the type the Assistant guessed for a supplier found by research. */
export const confirmTypeAction = defineAction({
  name: 'directory.supplier.confirm_type',
  schema: z.object({ supplierId: z.uuid() }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    await opsDb.$transaction((tx) =>
      writeTracked(
        tx,
        {
          actor: { kind: 'user', id: ctx.user.id },
          subjectType: 'company',
          subjectId: input.supplierId,
          changes: [
            { field: 'typeConfirmedById', before: null, after: ctx.user.id, kind: 'supplier' },
          ],
        },
        (t) =>
          t.supplierProfile.updateMany({
            where: { companyId: input.supplierId, typeConfirmedById: null },
            data: { typeConfirmedById: ctx.user.id },
          })
      )
    )
    revalidatePath(`/suppliers/${input.supplierId}`)
    return { confirmed: true }
  },
})
