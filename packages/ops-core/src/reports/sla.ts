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
  return `${[
    s.supplierRfq.graceWorkingDays
      ? `Supplier RFQ overdue ${n(s.supplierRfq.graceWorkingDays, 'working day')} after the supplier’s reply time`
      : 'Supplier RFQ overdue after the supplier’s reply time',
    `quotation after ${n(s.quotationNotSent.afterWorkingDaysFromLastSupplierQuote, 'working day')} from last supplier quote`,
    `call-back after ${n(s.callback.afterWorkingHours, 'working hour')}`,
    'invoice after its due date',
  ].join(' · ')}.`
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
  quotation_not_sent: 'Client quotations not sent',
  lines_to_review: 'Enquiry lines to review',
  callback: 'Call-backs past due',
  proposal: 'Proposals waiting on you',
  advance: 'Advance payments unpaid',
  invoice: 'Invoices overdue',
  inspection: 'Inspection releases pending',
}

/** The board's short type tag in the table. */
export const OVERDUE_TYPE_TAG: Readonly<Record<OverdueType, string>> = {
  supplier_rfq: 'Supplier RFQ',
  quotation_not_sent: 'Quotation',
  lines_to_review: 'Lines',
  callback: 'Call-back',
  proposal: 'Approval',
  advance: 'Advance',
  invoice: 'Invoice',
  inspection: 'Inspection',
}

/** Hours-based rules count working minutes; the rest count real time since the due moment. */
export const HOURS_BASED: ReadonlySet<OverdueType> = new Set([
  'lines_to_review',
  'callback',
  'proposal',
])
