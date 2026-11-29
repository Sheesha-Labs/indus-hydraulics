import 'server-only'
import { opsDb } from '@indus/ops-db'

/**
 * RFQ drafts per supplier (S12-T04). `draftableRfqs`: the RFQs of an enquiry that can be drafted now — a ref, at
 * least one line in the group, at least one supplier not removed, and nothing sent — with the version that keys
 * the drafting request (it changes when the group's lines or shortlist change).
 */
export async function draftableRfqs(
  enquiryId: string
): Promise<Array<{ id: string; ref: string; version: string }>> {
  const rfqs = await opsDb.supplierRfq.findMany({
    where: {
      enquiryId,
      kind: 'primary',
      status: { in: ['reserved', 'draft'] },
      tradeGroupId: { not: null },
    },
    select: {
      id: true,
      ref: true,
      updatedAt: true,
      tradeGroup: { select: { lines: { where: { cancelledAt: null }, select: { id: true } } } },
      recipients: {
        where: { removedAt: null },
        select: { id: true, status: true, updatedAt: true },
      },
    },
  })
  return rfqs
    .filter((r) => (r.tradeGroup?.lines.length ?? 0) > 0 && r.recipients.length > 0)
    .filter((r) =>
      r.recipients.every((x) => x.status === 'draft' || x.status === 'awaiting_approval')
    )
    .map((r) => ({
      id: r.id,
      ref: r.ref,
      version: [
        r.updatedAt.getTime(),
        r
          .tradeGroup!.lines.map((l) => l.id)
          .sort()
          .join('.'),
        r.recipients
          .map((x) => `${x.id}@${x.updatedAt.getTime()}`)
          .sort()
          .join('.'),
      ].join('|'),
    }))
}
