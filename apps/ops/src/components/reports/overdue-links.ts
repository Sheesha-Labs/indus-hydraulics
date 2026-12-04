import type { OverdueType } from '@indus/ops-core'

/** What an overdue row needs to say where its work is done. */
export interface OverdueLinkRow {
  itemType: OverdueType
  subjectId: string
  ref: string | null
  linkRef: string | null
}

const ACTION_LABEL: Record<OverdueType, string> = {
  invoice: 'Call accounts',
  advance: 'Call accounts',
  supplier_rfq: 'Escalate',
  proposal: 'Review',
  lines_to_review: 'Review',
  callback: 'Call',
  quotation_not_sent: 'Send',
  inspection: 'Chase',
}

const enc = encodeURIComponent

/**
 * The place each row's action opens (S33-T02): the invoice, the RFQ tracker on the recipient, the Review card, the
 * call-back, the quotation tab, the order's advance or inspection tab, or the enquiry's lines. Null when the row
 * names no record to open.
 */
export function overdueAction(r: OverdueLinkRow): { label: string; href: string } | null {
  const label = ACTION_LABEL[r.itemType]
  const on = r.linkRef
  switch (r.itemType) {
    case 'invoice':
      return r.ref ? { label, href: `/money/invoices/${enc(r.ref.replace(/^INDUS\//, ''))}` } : null
    case 'supplier_rfq':
      return on ? { label, href: `/enquiries/${enc(on)}/rfqs?recipient=${r.subjectId}` } : null
    case 'proposal':
      return on ? { label, href: `/review?card=${enc(on)}` } : null
    case 'callback':
      return { label, href: `/callbacks?item=${r.subjectId}` }
    case 'quotation_not_sent':
      return on ? { label, href: `/enquiries/${enc(on)}/quotation` } : null
    case 'inspection':
      return on ? { label, href: `/orders/${enc(on)}/inspection` } : null
    case 'advance':
      return on ? { label, href: `/orders/${enc(on)}/advance` } : null
    case 'lines_to_review':
      return on ? { label, href: `/enquiries/${enc(on)}/lines` } : null
  }
}
