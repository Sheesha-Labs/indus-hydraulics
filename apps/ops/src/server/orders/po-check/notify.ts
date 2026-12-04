import 'server-only'
import { opsDb } from '@indus/ops-db'
import { raiseNotification } from '../../notify/raise'
import { notifyKey } from '../../notify/resolvers'

/** S22-T03: "PO received" to everyone once, linking the PO check (ops.po.received). */
export async function notifyPoReceived(poCheckId: string): Promise<{ notified: boolean }> {
  const c = await opsDb.poCheck.findUnique({
    where: { id: poCheckId },
    select: {
      id: true,
      clientPoNumber: true,
      enquiryId: true,
      enquiry: { select: { ref: true, client: { select: { name: true } } } },
      quotation: { select: { number: true } },
    },
  })
  if (!c) return { notified: false }
  await raiseNotification({
    event: 'po_received',
    severity: 'info',
    title: `PO received from ${c.enquiry.client?.name ?? 'a client'}`,
    body: `${c.clientPoNumber ?? 'A PO'} against ${c.quotation?.number ?? c.enquiry.ref}. Check it against the quotation before the order is created.`,
    dedupeKey: notifyKey('po_received', c.id),
    actionUrl: `/enquiries/${c.enquiry.ref}/quotation?po=${c.id}`,
    enquiryId: c.enquiryId,
    audience: 'all',
  })
  return { notified: true }
}
