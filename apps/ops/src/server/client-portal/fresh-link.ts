import 'server-only'
import { opsDb } from '@indus/ops-db'
import type { ClientCallContext } from '../../lib/define-client-action'
import { TX_OPTIONS } from '../../lib/tx-options'
import { raiseNotification } from '../notify/raise'
import { notifyKey } from '../notify/resolvers'

/**
 * "Request a fresh link" (S18-T05, board 231): from an expired or regenerated link only, its signature verified.
 * One submission, one fresh_link_requested event, and the Owner sees it on Today with the document and who asked.
 * No link is ever sent automatically: a person regenerates and sends it.
 */
export async function requestFreshLink(
  input: { email?: string | undefined },
  ctx: ClientCallContext,
  now = new Date()
): Promise<void> {
  const { link, document } = ctx.link
  const email = input.email?.trim().toLowerCase() || null
  const sub = await opsDb.$transaction(async (tx) => {
    const s = await tx.clientPortalSubmission.create({
      data: {
        shareLinkId: link.id,
        kind: 'request_fresh_link',
        email,
        ipHash: ctx.ipHash,
        enquiryId: document?.enquiryId ?? null,
        createdAt: now,
      },
      select: { id: true },
    })
    await tx.shareLinkEvent.create({
      data: { linkId: link.id, kind: 'fresh_link_requested', at: now },
    })
    return s
  }, TX_OPTIONS)
  const what = document?.number ?? 'An order status page'
  await raiseNotification({
    event: 'fresh_link_requested',
    severity: 'info',
    title: `Fresh link asked for ${what}`,
    body: email ? `Asked by ${email}` : 'The visitor left no email',
    dedupeKey: notifyKey('fresh_link_requested', sub.id),
    actionUrl: link.documentId ? `/documents/${link.documentId}/share` : '/today',
    ...(document ? { subjectType: 'document' as const, subjectId: document.id } : {}),
    ...(document?.enquiryId ? { enquiryId: document.enquiryId } : {}),
  })
}
