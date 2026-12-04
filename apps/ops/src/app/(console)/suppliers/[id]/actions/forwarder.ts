'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../lib/define-action'
import { setForwarderRole } from '../../../../../server/directory/forwarders'

/** S25-T03: mark a directory company as a forwarder (or not). Owner or Helper; recorded. */
export const forwarderRoleAction = defineAction({
  name: 'directory.forwarder',
  schema: z.object({ companyId: z.uuid(), on: z.boolean() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await setForwarderRole(ctx.user, i.companyId, i.on)
    revalidatePath(`/suppliers/${i.companyId}`)
    revalidatePath('/suppliers')
    return { on: i.on }
  },
})
