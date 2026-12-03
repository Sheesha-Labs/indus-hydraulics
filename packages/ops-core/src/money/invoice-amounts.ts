import { add, compare, parseDecimal, sub, toDecimalString, type DecimalString } from './decimal'

/**
 * Tax invoice amounts (S26-T03, board 46). Exact decimals. The advance received is deducted as a negative line
 * ("Less advance received INDUS/PI{n}", setting invoices.advanceDeduction) up to the invoice's total; on a split
 * order the remainder carries to the next invoice.
 */
export function invoiceAmounts(i: {
  subtotal: DecimalString
  vat: DecimalString
  /** Advance received and not yet deducted on an earlier invoice. */
  advanceAvailable: DecimalString
}): {
  subtotal: string
  vat: string
  total: string
  advanceDeducted: string
  amountDue: string
  advanceCarried: string
} {
  const total = add(i.subtotal, i.vat)
  const avail = parseDecimal(i.advanceAvailable)
  const deducted = compare(avail, total) > 0 ? total : avail < 0n ? 0n : avail
  return {
    subtotal: toDecimalString(i.subtotal, 2),
    vat: toDecimalString(i.vat, 2),
    total: toDecimalString(total, 2),
    advanceDeducted: toDecimalString(deducted, 2),
    amountDue: toDecimalString(sub(total, deducted), 2),
    advanceCarried: toDecimalString(sub(avail < 0n ? 0n : avail, deducted), 2),
  }
}

/**
 * The due date from the order's payment terms: "60 days from invoice", "30 DAYS FROM DELIVERY", "net 45";
 * advance-only or unreadable terms fall back to the invoice date (due on receipt).
 */
export function dueDateFromTerms(i: {
  invoiceDate: string
  deliveredDate: string | null
  paymentTerms: string | null
}): {
  dueDate: string
  days: number
  from: 'invoice' | 'delivery'
} {
  const t = i.paymentTerms ?? ''
  const m =
    /(\d{1,3})\s*days?\s*(?:from|after)\s*(?:the\s+)?(invoice|delivery|dn|b\/?l|receipt)/i.exec(
      t
    ) ?? /\bnet\s*(\d{1,3})\b/i.exec(t)
  const days = m ? Number(m[1]) : 0
  const from = m?.[2] && /deliver|dn/i.test(m[2]) && i.deliveredDate ? 'delivery' : 'invoice'
  const base = from === 'delivery' ? i.deliveredDate! : i.invoiceDate
  const d = new Date(Date.parse(`${base}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
  return { dueDate: d, days, from }
}
