import 'server-only'
import { opsDb } from '@indus/ops-db'

/**
 * Board 141 · the RFQ states that show on the RFQs tab (S14-T04), each a banner above the tracker: the purchase
 * mailbox's daily limit reached with RFQs queued (they go at the reset or the supplier's 09:00, never from
 * sales@), the mailbox down with sends waiting for it, a send that failed for one supplier (fix the contact, then
 * a person resends — never automatically), and an RFQ every supplier regretted (find others). Two reads.
 */
export interface RfqStates {
  capHeld: { mailbox: string; cap: number; queued: number } | null
  mailboxDown: { mailbox: string; queued: number } | null
  failed: Array<{ key: string; supplier: string; supplierId: string; rfqRef: string; reason: string }>
  allRegretted: Array<{ rfqRef: string; group: string }>
}

const SUPPLIER_KINDS = ['supplier_rfq', 'supplier_chaser', 'supplier_rfq_change', 'supplier_rfq_withdrawal', 'client_answer_share'] as const

export async function getRfqStates(enquiryId: string): Promise<RfqStates> {
  const [rows, rfqs] = await Promise.all([
    opsDb.outboundEmail.findMany({
      where: {
        enquiryId,
        kind: { in: [...SUPPLIER_KINDS] },
        OR: [
          { status: { in: ['held', 'waiting_for_mailbox'] } },
          { status: 'failed', kind: 'supplier_rfq', updatedAt: { gt: new Date(Date.now() - 14 * 86_400_000) } },
        ],
      },
      select: {
        id: true,
        status: true,
        holdReason: true,
        failureReason: true,
        companyId: true,
        subjectId: true,
        mailbox: { select: { address: true, dailySendCap: true } },
      },
    }),
    opsDb.supplierRfq.findMany({
      where: { enquiryId, status: 'sent' },
      select: {
        ref: true,
        tradeGroup: { select: { name: true } },
        recipients: { where: { removedAt: null }, select: { status: true, supplier: { select: { id: true, name: true } }, id: true } },
      },
    }),
  ])
  const capRows = rows.filter((r) => r.status === 'held' && r.holdReason === 'cap')
  const down = rows.filter((r) => r.status === 'waiting_for_mailbox')
  const failed = rows.filter((r) => r.status === 'failed')
  const recipientOf = (id: string | null) =>
    rfqs.flatMap((q) => q.recipients.map((r) => ({ ...r, ref: q.ref }))).find((r) => r.id === id)
  return {
    capHeld: capRows.length
      ? { mailbox: capRows[0]!.mailbox?.address ?? 'purchase@', cap: capRows[0]!.mailbox?.dailySendCap ?? 0, queued: capRows.length }
      : null,
    mailboxDown: down.length ? { mailbox: down[0]!.mailbox?.address ?? 'purchase@', queued: down.length } : null,
    failed: failed.flatMap((f) => {
      const r = recipientOf(f.subjectId)
      return r && r.status === 'draft'
        ? [{ key: f.id, supplier: r.supplier.name, supplierId: r.supplier.id, rfqRef: r.ref, reason: f.failureReason ?? 'The send failed' }]
        : []
    }),
    allRegretted: rfqs
      .filter((q) => q.recipients.length > 0 && q.recipients.every((r) => r.status === 'regretted'))
      .map((q) => ({ rfqRef: q.ref, group: q.tradeGroup?.name ?? 'this group' })),
  }
}
