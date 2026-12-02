/**
 * What a website submission joins (S19-T03, board 238 "duplicate" and "merged"). Pure: the caller loads the
 * visitor's recent records (same email, or the same E.164 phone) and hands them in.
 *
 *   merge          an RFQ and a call-back from the same visitor within `mergeMinutes` are one enquiry: the
 *                  call-back is attached to the RFQ's enquiry (the call opens it), or the RFQ joins the
 *                  enquiry a call-back already has
 *   join_enquiry   the same visitor within `windowDays` with an enquiry still open: the new lines and message
 *                  join it ("Website form again")
 *   join_lead      a call-back from a visitor whose lead is still open joins that lead
 *   new            anything else
 *
 * A closed enquiry (won, lost, regretted, closed) is never joined: the visitor is asking again.
 */
export interface RecentSubmission {
  id: string
  kind: 'website_rfq' | 'callback'
  receivedAt: Date
  enquiryId: string | null
  callbackRequestId: string | null
}

export interface OpenEnquiryRow {
  id: string
  ref: string
  receivedAt: Date
}

export interface OpenLeadRow {
  id: string
  ref: string
}

export type DuplicateDecision =
  | {
      kind: 'merge'
      withSubmissionId: string
      enquiryId: string | null
      callbackRequestId: string | null
    }
  | { kind: 'join_enquiry'; enquiryId: string; ref: string }
  | { kind: 'join_lead'; leadId: string; ref: string }
  | { kind: 'new' }

export interface DuplicateInput {
  kind: 'website_rfq' | 'callback'
  receivedAt: Date
  recent: readonly RecentSubmission[]
  openEnquiries: readonly OpenEnquiryRow[]
  openLeads: readonly OpenLeadRow[]
  windowDays: number
  mergeMinutes: number
}

const MINUTE = 60_000
const DAY = 86_400_000

export function decideDuplicate(i: DuplicateInput): DuplicateDecision {
  const t = i.receivedAt.getTime()
  const within = (d: Date, ms: number) => t - d.getTime() >= 0 && t - d.getTime() <= ms

  // The other kind, a few minutes earlier: one enquiry, not two.
  if (i.mergeMinutes > 0) {
    const other = [...i.recent]
      .filter((r) => r.kind !== i.kind && within(r.receivedAt, i.mergeMinutes * MINUTE))
      .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())[0]
    if (other)
      return {
        kind: 'merge',
        withSubmissionId: other.id,
        enquiryId: other.enquiryId,
        callbackRequestId: other.callbackRequestId,
      }
  }

  const open = [...i.openEnquiries]
    .filter((e) => within(e.receivedAt, i.windowDays * DAY))
    .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())[0]
  if (i.kind === 'website_rfq' && open)
    return { kind: 'join_enquiry', enquiryId: open.id, ref: open.ref }

  if (i.kind === 'callback') {
    if (open) return { kind: 'join_enquiry', enquiryId: open.id, ref: open.ref }
    const lead = i.openLeads[0]
    if (lead) return { kind: 'join_lead', leadId: lead.id, ref: lead.ref }
  }
  return { kind: 'new' }
}
