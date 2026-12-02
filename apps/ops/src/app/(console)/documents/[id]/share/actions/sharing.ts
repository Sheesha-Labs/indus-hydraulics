'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { SHARE_KINDS, type ShareKind } from '@indus/ops-core'
import { defineAction } from '../../../../../../lib/define-action'
import { SafeError } from '../../../../../../lib/safe-message'
import {
  regenerateLink,
  setLinkExpiry,
  withdrawLink,
} from '../../../../../../server/documents/links'
import { copyLinkUrl, setShareOnline } from '../../../../../../server/documents/sharing'

/**
 * Board 232 (S18-T06): sharing a client document online. Owner and Helper; every change writes an activity row
 * through the links service (writeTracked). Turning sharing off withdraws the live link ("sharing turned off");
 * regenerate and revoke act on the next request to the old URL.
 */
const id = z.uuid()
const by = (user: { id: string }) => ({ kind: 'user' as const, id: user.id })
const refresh = (documentId: string | undefined) => {
  if (documentId) revalidatePath(`/documents/${documentId}/share`)
}

export const setShareOnlineAction = defineAction({
  name: 'sharing.set_online',
  schema: z
    .object({
      documentId: id.optional(),
      orderId: id.optional(),
      kind: z.enum(SHARE_KINDS as [ShareKind, ...ShareKind[]]),
      on: z.boolean(),
      page: id,
    })
    .refine((v) => !!v.documentId !== !!v.orderId, 'A document or an order'),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    await setShareOnline(i, by(ctx.user))
    refresh(i.page)
    return { on: i.on }
  },
})

export const regenerateShareLinkAction = defineAction({
  name: 'sharing.regenerate',
  schema: z.object({ linkId: id, page: id }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const r = await regenerateLink(i.linkId, by(ctx.user))
    refresh(i.page)
    return { url: r.url }
  },
})

export const setShareLinkExpiryAction = defineAction({
  name: 'sharing.set_expiry',
  schema: z.object({
    linkId: id,
    days: z.union([z.literal(30), z.literal(60), z.literal(90)]),
    page: id,
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const at = await setLinkExpiry(i.linkId, i.days, by(ctx.user))
    refresh(i.page)
    return { expiresAt: at.toISOString() }
  },
})

export const revokeShareLinkAction = defineAction({
  name: 'sharing.revoke',
  schema: z.object({
    linkId: id,
    reason: z.string().trim().min(3, 'Say why, for the record.').max(300),
    page: id,
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const done = await withdrawLink(i.linkId, i.reason, by(ctx.user))
    if (!done) throw new SafeError('This link was already revoked.')
    refresh(i.page)
    return { revoked: true }
  },
})

/** A read: the live link's URL, signed again with the current secret, for the clipboard. */
export const copyShareLinkAction = defineAction({
  name: 'sharing.copy',
  schema: z.object({ linkId: id }),
  roles: ['owner', 'helper'],
  handler: async (i) => ({ url: await copyLinkUrl(i.linkId) }),
})
