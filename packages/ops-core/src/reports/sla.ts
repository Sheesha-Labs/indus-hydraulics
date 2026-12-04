/**
 * Report SLAs (S33-T01, boards 53–55): what counts as overdue, from the settings row `reports.sla` (never a
 * constant), and the rule sentence the Overdue page prints. Pure.
 */
export interface ReportSla {
  supplierRfq: { basis: 'reply_by'; graceWorkingDays: number }
  quotationNotSent: { afterWorkingDaysFromLastSupplierQuote: number }
  linesToReview: { afterWorkingHours: number }
  callback: { afterWorkingHours: number }
  proposalWaiting: { afterWorkingHours: number }
  advanceUnpaid: { afterDaysFromProforma: number }
  invoice: { basis: 'due_date' }
  inspectionRelease: { afterWorkingDaysFromScheduled: number }
}

const n = (k: number, word: string) => `${k} ${word}${k === 1 ? '' : 's'}`

export function ruleSentence(s: ReportSla): string {
  return [
    s.supplierRfq.graceWorkingDays
      ? `Supplier RFQ overdue ${n(s.supplierRfq.graceWorkingDays, 'working day')} after the supplier's reply time`
      : "Supplier RFQ overdue after the supplier's reply time",
    `quotation after ${n(s.quotationNotSent.afterWorkingDaysFromLastSupplierQuote, 'working day')} from last supplier quote`,
    `lines to review after ${n(s.linesToReview.afterWorkingHours, 'working hour')}`,
    `call-back after ${n(s.callback.afterWorkingHours, 'working hour')}`,
    `proposal after ${n(s.proposalWaiting.afterWorkingHours, 'working hour')}`,
    `advance after ${n(s.advanceUnpaid.afterDaysFromProforma, 'day')} from the proforma`,
    'invoice after its due date',
    `inspection release after ${n(s.inspectionRelease.afterWorkingDaysFromScheduled, 'working day')} from the date`,
  ].join(' · ')
}

export const OVERDUE_TYPES = [
  'supplier_rfq',
  'quotation_not_sent',
  'lines_to_review',
  'callback',
  'proposal',
  'advance',
  'invoice',
  'inspection',
] as const
export type OverdueType = (typeof OVERDUE_TYPES)[number]

export const OVERDUE_TYPE_LABEL: Readonly<Record<OverdueType, string>> = {
  supplier_rfq: 'Supplier RFQs unanswered',
  quotation_not_sent: 'Quotations not sent',
  lines_to_review: 'Lines to review',
  callback: 'Call-backs not made',
  proposal: 'Proposals waiting',
  advance: 'Advances unpaid',
  invoice: 'Invoices overdue',
  inspection: 'Inspection releases pending',
}

/** Ageing buckets of the Overdue bars, in working-agnostic real days. */
export function ageingBucket(
  overdueMinutes: number
): '< 1 day' | '1–3 days' | '3–7 days' | '> 7 days' {
  const d = overdueMinutes / 1440
  return d < 1 ? '< 1 day' : d < 3 ? '1–3 days' : d < 7 ? '3–7 days' : '> 7 days'
}
