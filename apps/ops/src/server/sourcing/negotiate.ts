import 'server-only'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { requestActionQuietly } from '../assistant/request'

/**
 * "Ask for better price" (S16-T06): queues `negotiate_supplier_price` for one confirmed quote and the lines asked
 * about; the card waits in Review (Draft and ask). `target` is a sentence the person typed with Indus's own figure
 * ("We need to be nearer EUR 1,550 per unit"); nothing else is added. Exposed for S17-T06 (board 107 option 3).
 */
export async function draftPriceAsk(
  input: { ref: string; quoteId: string; lineIds: readonly string[]; target?: string | null },
  who: { id: string }
): Promise<{ queued: boolean }> {
  const q = await opsDb.supplierQuote.findUnique({
    where: { id: input.quoteId },
    select: {
      status: true,
      enquiryId: true,
      enquiry: { select: { ref: true } },
      lines: { where: { id: { in: [...input.lineIds] } }, select: { id: true } },
      sources: { where: { messageId: { not: null } }, select: { id: true }, take: 1 },
    },
  })
  if (!q || q.enquiry.ref !== input.ref) throw new SafeError('That quote is not on this enquiry.')
  if (q.status !== 'confirmed') throw new SafeError('Only a confirmed quote can be negotiated.')
  if (!q.sources.length)
    throw new SafeError('This quote came by hand: there is no supplier thread to ask in.')
  if (input.lineIds.length && q.lines.length !== input.lineIds.length)
    throw new SafeError('Those lines are not on this quote.')
  const target = input.target?.trim() || null
  if (target && target.length > 200) throw new SafeError('Keep the target to one short sentence.')
  return {
    queued: await requestActionQuietly({
      actionKey: 'negotiate_supplier_price',
      subjectType: 'supplier_quote',
      subjectId: input.quoteId,
      enquiryId: q.enquiryId,
      trigger: 'person',
      origin: 'live',
      sourceVersion: `ask:${[...input.lineIds].sort().join('.')}@${Date.now()}`,
      requestedById: who.id,
      hint: target,
    }),
  }
}
