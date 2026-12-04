import 'server-only'
import { opsDb } from '@indus/ops-db'
import type { RevisionFormLine } from '../components/enquiry/revision/RevisionForm'

/**
 * Board 24's entry (S23-T01): the lines as quoted on the live quotation and the enquiry's trade groups, for a
 * person to record the client's revision. Null when nothing has been sent (a draft is edited, not revised).
 */
export interface RevisionFormData {
  enquiryId: string
  enquiryRef: string
  quotationNumber: string
  lines: RevisionFormLine[]
  groups: Array<{ id: string; name: string }>
  /** Recorded and not yet applied, to open instead. */
  pending: string[]
}

export async function getRevisionForm(enquiryRef: string): Promise<RevisionFormData | null> {
  const e = await opsDb.enquiry.findUnique({
    where: { ref: enquiryRef },
    select: {
      id: true,
      ref: true,
      quotations: {
        where: {
          sentAt: { not: null },
          status: { in: ['sent', 'viewed', 'evaluating'] },
          supersededBy: null,
        },
        orderBy: { sentAt: 'desc' },
        take: 1,
        select: { number: true },
      },
      lines: {
        where: { cancelledAt: null, status: { notIn: ['cancelled', 'regretted'] } },
        orderBy: { no: 'asc' },
        select: { id: true, no: true, description: true, clientPartNo: true, qty: true, uom: true },
      },
      tradeGroups: { orderBy: { name: 'asc' }, select: { id: true, name: true } },
      revisions: { where: { appliedAt: null }, select: { label: true } },
    },
  })
  const q = e?.quotations[0]
  if (!e || !q) return null
  return {
    enquiryId: e.id,
    enquiryRef: e.ref,
    quotationNumber: q.number ?? 'the quotation',
    lines: e.lines.map((l) => ({
      lineId: l.id,
      lineNo: l.no,
      description: l.description,
      clientPartNo: l.clientPartNo,
      qty: Number(l.qty.toString()),
      uom: l.uom,
    })),
    groups: e.tradeGroups,
    pending: e.revisions.map((r) => r.label),
  }
}
