import 'server-only'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { requestActionQuietly } from '../assistant/request'

/**
 * "Send" on the Quotation tab (S17-T04): asks #20 for the send card of the draft as it stands. The same version
 * asks once (the idempotency key); a later change to the quotation makes the open card stale and Send asks again.
 */
export async function requestQuotationSend(
  enquiryId: string,
  by: { id: string }
): Promise<{ quotationId: string }> {
  const q = await opsDb.quotation.findFirst({
    where: { enquiryId, status: { in: ['draft', 'awaiting_approval'] }, number: null },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      version: true,
      lines: { where: { status: 'priced' }, select: { id: true }, take: 1 },
    },
  })
  if (!q) throw new SafeError('Price the quotation first.')
  if (!q.lines.length) throw new SafeError('No line has a price yet.')
  const ok = await requestActionQuietly({
    actionKey: 'send_quotation',
    subjectType: 'quotation',
    subjectId: q.id,
    enquiryId,
    trigger: 'quotation.send',
    origin: 'live',
    sourceVersion: `send:v${q.version}`,
    requestedById: by.id,
  })
  if (!ok) throw new SafeError('The send card could not be prepared; try again in a moment.')
  return { quotationId: q.id }
}

/** The open #20 card for an enquiry, if any (the Quotation tab links to it). */
export async function openSendCard(enquiryId: string) {
  return opsDb.assistantAction.findFirst({
    where: {
      actionKey: 'send_quotation',
      enquiryId,
      state: { in: ['proposed', 'later', 'queued'] },
    },
    orderBy: { createdAt: 'desc' },
    select: { ref: true, state: true, staleAt: true },
  })
}
