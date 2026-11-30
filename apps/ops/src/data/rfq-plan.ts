import 'server-only'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access'
import { REVIEW_SELECT, reviewCardOf, type ReviewCard } from './review'

/**
 * Board 136 · the send plan of one IH-RFQ ref (S12-T05): the open Send supplier RFQs card for that RFQ, drawn as
 * Review draws it (one ProposalCard renderer, ADR-09), with the plan table inside. One read: the latest card for the
 * RFQ that is waiting, deferred, queued or just failed.
 */
export interface RfqPlanView {
  enquiryRef: string
  rfqRef: string
  card: ReviewCard | null
  /** The card's state when it is not waiting for a decision ("Queued · undo 4:12", "Sent"). */
  state: string | null
}

export async function getRfqPlanView(
  enquiryRef: string,
  rfqRef: string,
  user: Pick<OpsUser, 'id' | 'role' | 'canSeeMargins'>,
  now = new Date()
): Promise<RfqPlanView | null> {
  const rfq = await opsDb.supplierRfq.findUnique({
    where: { ref: rfqRef },
    select: { id: true, enquiry: { select: { ref: true } } },
  })
  if (!rfq || rfq.enquiry.ref !== enquiryRef) return null
  const row = await opsDb.assistantAction.findFirst({
    where: {
      actionKey: 'send_supplier_rfqs',
      subjectId: rfq.id,
      state: { in: ['proposed', 'later', 'queued', 'failed', 'done'] },
    },
    orderBy: { createdAt: 'desc' },
    ...REVIEW_SELECT,
  })
  return {
    enquiryRef,
    rfqRef,
    card: row ? reviewCardOf(row, user, now) : null,
    state: row?.state ?? null,
  }
}
