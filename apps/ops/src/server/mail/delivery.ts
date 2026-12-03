import 'server-only'
import { opsDb } from '@indus/ops-db'
import { writeTracked } from '../assistant/write-tracked'

/**
 * The Resend delivery log (S19-T05, board 236 "Sent log"): an event the webhook verified, applied to the
 * outbound_email row with that provider id. Only the type and the id are read; nothing else in the payload is
 * trusted. Statuses only move forward (sent → delayed → delivered; bounced and complained are final), so a late
 * "delayed" never hides a delivery. A bounce or a spam complaint on a contact's address marks the contact
 * (bouncedAt), tracked, so nobody mails it again by mistake.
 */
export const DELIVERY_STATUS: Record<string, string> = {
  'email.sent': 'sent',
  'email.delivery_delayed': 'delayed',
  'email.delivered': 'delivered',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
}
const RANK: Record<string, number> = {
  sent: 1,
  delayed: 2,
  delivered: 3,
  bounced: 4,
  complained: 5,
}

export function nextDeliveryStatus(current: string | null, incoming: string): string {
  if (!current || !RANK[current]) return incoming
  if (current === 'bounced' || current === 'complained') return current
  return (RANK[incoming] ?? 0) > RANK[current]! ? incoming : current
}

export type DeliveryResult =
  | { status: 'ignored'; why: string }
  | { status: 'recorded'; outboundId: string; deliveryStatus: string; contactMarked: boolean }

export async function recordDelivery(e: {
  type: string
  emailId: string
}): Promise<DeliveryResult> {
  const incoming = DELIVERY_STATUS[e.type]
  if (!incoming) return { status: 'ignored', why: `type ${e.type}` }
  return opsDb.$transaction(async (tx) => {
    const row = await tx.outboundEmail.findFirst({
      where: { providerMessageId: e.emailId },
      select: {
        id: true,
        deliveryStatus: true,
        contactId: true,
        enquiryId: true,
        toAddresses: true,
      },
    })
    if (!row) return { status: 'ignored', why: 'no such email' } as const
    const next = nextDeliveryStatus(row.deliveryStatus, incoming)
    if (next !== row.deliveryStatus)
      await tx.outboundEmail.update({ where: { id: row.id }, data: { deliveryStatus: next } })
    let contactMarked = false
    if ((next === 'bounced' || next === 'complained') && row.contactId) {
      const c = await tx.contact.findUnique({
        where: { id: row.contactId },
        select: { id: true, bouncedAt: true, email: true },
      })
      if (c && !c.bouncedAt && c.email && row.toAddresses.includes(c.email.toLowerCase())) {
        await writeTracked(
          tx,
          {
            actor: { kind: 'system' },
            enquiryId: row.enquiryId,
            subjectType: 'contact',
            subjectId: c.id,
            changes: [
              { field: 'email', before: 'reachable', after: 'unreachable', kind: 'contact' },
            ],
            note:
              next === 'bounced'
                ? 'The address bounced a system email'
                : 'Marked a system email as spam',
          },
          (t) => t.contact.update({ where: { id: c.id }, data: { bouncedAt: new Date() } })
        )
        contactMarked = true
      }
    }
    return { status: 'recorded', outboundId: row.id, deliveryStatus: next, contactMarked } as const
  })
}
