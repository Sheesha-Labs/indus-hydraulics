'use server'

import { revalidatePath, revalidateTag } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../lib/define-action'
import { getSettingEntry } from '../../../../../server/settings/get'
import { updateSetting } from '../../../../../server/settings/update'
import { saveZohoMapping } from '../../../../../server/zoho/mapping'
import { pauseZohoSync, resumeZohoSync, retryPushItem } from '../../../../../server/zoho/outbox'

/** Board 205 (S27-T01): mapping, retry, pause and the accountant's address are the Owner's; a Helper reads. */
const done = () => revalidatePath('/settings/accounting')

export const saveMappingAction = defineAction({
  name: 'zoho.mapping.save',
  schema: z.object({
    section: z.enum(['tax_rate', 'account', 'item', 'currency']),
    localKey: z.string().trim().min(1).max(40),
    zohoId: z.string().trim().max(40).nullable(),
  }),
  roles: ['owner'],
  handler: async (i) => {
    await saveZohoMapping(i)
    done()
    return null
  },
})

export const retryPushAction = defineAction({
  name: 'zoho.push.retry',
  schema: z.object({ itemId: z.uuid() }),
  roles: ['owner'],
  handler: async (i) => {
    const ok = await retryPushItem(i.itemId)
    done()
    return { ok }
  },
})

export const refreshReferenceAction = defineAction({
  name: 'zoho.reference.refresh',
  schema: z.object({}),
  roles: ['owner'],
  handler: async () => {
    revalidateTag('zoho-reference', { expire: 0 })
    done()
    return null
  },
})

export const pauseSyncAction = defineAction({
  name: 'zoho.sync.pause',
  schema: z.object({ pause: z.boolean() }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    if (i.pause) await pauseZohoSync(ctx.user.id)
    else await resumeZohoSync()
    done()
    return null
  },
})

export const saveAccountantEmailAction = defineAction({
  name: 'money.accountant_email',
  schema: z.object({ email: z.string().trim().toLowerCase().max(200), version: z.number().int() }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const cur = await getSettingEntry('money')
    await updateSetting(
      'money',
      { ...cur.value, accountantEmail: i.email ? i.email : null },
      i.version,
      ctx.user
    )
    done()
    return null
  },
})
