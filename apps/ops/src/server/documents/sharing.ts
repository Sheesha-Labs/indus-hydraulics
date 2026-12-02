import 'server-only'
import type { ShareKind } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { createShareLink, linkUrl, withdrawLink, type LinkActor } from './links'

/**
 * Board 232's switches (S18-T06): sharing a document (or an order's status page) on creates a link when none is
 * live; off withdraws the live one with the reason "sharing turned off".
 */
export async function setShareOnline(
  i: {
    documentId?: string | undefined
    orderId?: string | undefined
    kind: ShareKind
    on: boolean
  },
  by: LinkActor
): Promise<void> {
  const where = i.documentId ? { documentId: i.documentId } : { orderId: i.orderId! }
  const live = await opsDb.shareLink.findFirst({
    where: { ...where, status: 'active' },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  })
  if (i.on && !live) {
    const enquiryId = i.documentId
      ? ((
          await opsDb.document.findUnique({
            where: { id: i.documentId },
            select: { enquiryId: true },
          })
        )?.enquiryId ?? null)
      : ((await opsDb.order.findUnique({ where: { id: i.orderId! }, select: { enquiryId: true } }))
          ?.enquiryId ?? null)
    await createShareLink({ kind: i.kind, ...where, by, enquiryId })
  }
  if (!i.on && live) await withdrawLink(live.id, 'sharing turned off', by)
}

/** "Copy link": the live link's URL, re-signed with the current secret. */
export async function copyLinkUrl(linkId: string): Promise<string> {
  const l = await opsDb.shareLink.findUnique({
    where: { id: linkId },
    select: { lid: true, expiresAt: true, pathPrefix: true, status: true },
  })
  if (!l || l.status !== 'active') throw new SafeError('This link is no longer live.')
  return linkUrl(l)
}
