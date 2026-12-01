import 'server-only'
import { opsDb } from '@indus/ops-db'
import { setActor } from '../assistant/write-tracked'
import { requestAction } from '../assistant/request'
import { bumpCounters } from '../assistant/live-counter'
import { rfqsLiveKey } from '../sourcing/recipient-transition'
import type { Precheck } from './engine/prechecks'
import type { CaptureContext } from './load'
import type { PersistResult } from './persist'

/**
 * Step 4 of ops.quote.capture (S15-T03): what follows a capture. Each new or revised quote asks #17 (confirm on its
 * own or a Review card); an unclear currency or an unreadable value asks ask_open_copy for a drafted question in the
 * supplier's thread; a portal link becomes a task for the Owner (the Assistant never logs in). A password-protected
 * attachment was already asked about by the mail router (S05).
 */
export async function afterCapture(
  ctx: CaptureContext,
  persisted: PersistResult,
  prechecks: readonly Precheck[]
): Promise<{ requested: string[]; task: string | null }> {
  const requested: string[] = []
  for (const q of persisted.quotes) {
    if (q.outcome === 'duplicate' || q.outcome === 'fragment') continue
    const id = await requestAction({
      actionKey: 'capture_supplier_quotes',
      subjectType: 'supplier_quote',
      subjectId: q.quoteId,
      enquiryId: ctx.rfq?.enquiryId ?? null,
      trigger: 'quote.captured',
      origin: 'live',
      sourceVersion: `${q.quoteId}:${q.exceptions}`,
    })
    if (id) requested.push(id)
    if (!ctx.messageId) continue
    const kinds = await opsDb.quoteException.findMany({
      where: {
        quoteId: q.quoteId,
        status: 'open',
        kind: { in: ['currency_unclear', 'unreadable_value'] },
      },
      select: { kind: true },
    })
    for (const k of new Set(kinds.map((x) => x.kind))) {
      const ask = await requestAction({
        actionKey: 'ask_open_copy',
        subjectType: 'supplier_quote',
        subjectId: q.quoteId,
        enquiryId: ctx.rfq?.enquiryId ?? null,
        trigger: 'quote.captured',
        origin: 'live',
        sourceVersion: `${k === 'currency_unclear' ? 'currency' : 'clearer'}:${q.quoteId}`,
      })
      if (ask) requested.push(ask)
    }
  }
  let task: string | null = null
  const portal = prechecks.find((p) => p.kind === 'portal_link')
  if (portal && ctx.rfq && ctx.messageId) {
    const rfq = ctx.rfq
    task = await opsDb.$transaction(async (tx) => {
      await setActor(tx, { kind: 'assistant' })
      const exists = await tx.task.findFirst({
        where: {
          kind: 'download_portal_file',
          subjectType: 'mail_message',
          subjectId: ctx.messageId!,
        },
        select: { id: true },
      })
      if (exists) return exists.id
      const owner = await tx.user.findFirst({
        where: { role: 'owner', status: 'active' },
        select: { id: true },
      })
      const t = await tx.task.create({
        data: {
          title: `Download the quote from ${rfq.supplierName}'s portal, then drop it in (${rfq.rfqRef})`,
          kind: 'download_portal_file',
          source: 'assistant',
          status: 'open',
          assigneeId: owner?.id ?? null,
          enquiryId: rfq.enquiryId,
          subjectType: 'mail_message',
          subjectId: ctx.messageId!,
          notes: `The supplier says the quote is on their portal. The Assistant never logs in.\n${portal.url}`,
        },
        select: { id: true },
      })
      return t.id
    })
  }
  if (ctx.rfq) await bumpCounters([rfqsLiveKey(ctx.rfq.enquiryRef)])
  return { requested, task }
}
