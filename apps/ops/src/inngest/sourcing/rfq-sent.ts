import { opsDb } from '@indus/ops-db'
import { gmailFor } from '../../server/gmail/mailbox-client'
import { ensureIndusLabels, labelIdFor } from '../../server/gmail/labels'
import { defineOpsFunction } from '../define'

/**
 * ops.rfq.sent (S12-T05): after a supplier RFQ has left (the action settled the row: recipient sent, RFQ sent), its
 * Gmail message gets the Indus/RFQ label, created in the mailbox on first use. S14-T04: `ops/rfq.withdrawn` files the
 * RFQ message of a supplier closed quietly under Indus/Withdrawn the same way (board 140); S17-T04: `ops/quotation.sent`
 * files a sent client quotation under Indus/Quotation (board 157). House lane; exempt from
 * pause (it only files a message that already left). A Gmail failure is retried; the send itself never is.
 */
export const rfqSent = defineOpsFunction(
  { id: 'ops.rfq.sent', lane: 'house', retries: 3, pause: 'exempt' },
  [{ event: 'ops/rfq.sent' }, { event: 'ops/rfq.withdrawn' }, { event: 'ops/quotation.sent' }],
  async ({ event, step }) => {
    const outboundId = String(event.data.outboundId)
    const kind =
      event.name === 'ops/rfq.withdrawn'
        ? ('withdrawn' as const)
        : event.name === 'ops/quotation.sent'
          ? ('quotation' as const)
          : ('rfq' as const)
    const row = await step.run('load', () =>
      opsDb.outboundEmail.findUnique({
        where: { id: outboundId },
        select: { mailboxId: true, gmailMessageId: true, status: true },
      })
    )
    if (!row?.gmailMessageId || !row.mailboxId || row.status !== 'sent')
      return { skipped: 'not sent' }
    const mailboxId = row.mailboxId
    const messageId = row.gmailMessageId
    const labelled = await step.run('label', async () => {
      const gmail = gmailFor(mailboxId, 'live')
      let id = await labelIdFor(mailboxId, kind)
      if (!id) {
        await ensureIndusLabels(mailboxId, gmail)
        id = await labelIdFor(mailboxId, kind)
      }
      if (!id) return false
      await gmail.messages.modify({ id: messageId, addLabelIds: [id] })
      return true
    })
    return { outboundId, labelled }
  }
)
