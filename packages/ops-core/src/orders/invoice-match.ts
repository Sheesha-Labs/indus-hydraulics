import { add, compare, mul, sub, toDecimalString, type DecimalString } from '../money/decimal'

/**
 * Board 200 · a supplier's commercial invoice against the PO (S28-T06). Pure. Lines pair by the PO line the invoice
 * names, else in order; a line differs when its quantity differs or its amount moves by more than 0.01. A charge the
 * PO does not carry is unagreed (tolerance 0). The invoice matches only when nothing differs, no unagreed charge is
 * left and the currency is the PO's.
 */
export interface MatchPoLine {
  position: number
  qty: DecimalString
  unitPrice: DecimalString
}
export interface MatchInvoice {
  currency: string
  lines: ReadonlyArray<{
    poLineRef?: number | null
    qty: DecimalString
    unitPrice: DecimalString
  }>
  charges: ReadonlyArray<{ label: string; amount: DecimalString }>
  total: DecimalString
}
export interface InvoiceLineDelta {
  position: number | null
  qtyDelta: DecimalString
  amountDelta: DecimalString
}
export interface InvoiceMatch {
  status: 'matched' | 'mismatch'
  lineDeltas: InvoiceLineDelta[]
  unagreedCharges: Array<{ label: string; amount: DecimalString }>
  /** Invoice total less the PO total (positive: the supplier invoiced more). */
  totalDelta: DecimalString
  currencyMismatch: boolean
  /** "+EUR 1,100" */
  sentence: string
}

const AMOUNT_TOLERANCE = '0.01'
const abs = (v: DecimalString) => (compare(v, '0') < 0 ? toDecimalString(sub('0', v), 4) : v)

export function matchSupplierInvoice(i: {
  poLines: readonly MatchPoLine[]
  poTotal: DecimalString
  poCurrency: string
  /** Charges agreed on the PO or the quote (labels, case-insensitive). */
  agreedCharges?: readonly string[]
  invoice: MatchInvoice
}): InvoiceMatch {
  const deltas: InvoiceLineDelta[] = []
  const used = new Set<number>()
  for (const l of i.invoice.lines) {
    const po =
      (l.poLineRef != null ? i.poLines.find((p) => p.position === l.poLineRef) : null) ??
      i.poLines.filter((p) => !used.has(p.position))[0] ??
      null
    if (po) used.add(po.position)
    const invAmount = mul(l.qty, l.unitPrice)
    const poAmount = po ? mul(po.qty, po.unitPrice) : 0n
    const qtyDelta = toDecimalString(sub(l.qty, po?.qty ?? '0'), 4)
    const amountDelta = toDecimalString(sub(invAmount, poAmount), 4)
    if (compare(qtyDelta, '0') !== 0 || compare(abs(amountDelta), AMOUNT_TOLERANCE) > 0)
      deltas.push({ position: po?.position ?? null, qtyDelta, amountDelta })
  }
  for (const p of i.poLines)
    if (!used.has(p.position))
      deltas.push({
        position: p.position,
        qtyDelta: toDecimalString(sub('0', p.qty), 4),
        amountDelta: toDecimalString(sub('0', mul(p.qty, p.unitPrice)), 4),
      })
  const agreed = new Set((i.agreedCharges ?? []).map((x) => x.trim().toLowerCase()))
  const unagreed = i.invoice.charges.filter(
    (c) => compare(c.amount, '0') !== 0 && !agreed.has(c.label.trim().toLowerCase())
  )
  const totalDelta = toDecimalString(sub(i.invoice.total, i.poTotal), 4)
  const currencyMismatch = i.invoice.currency.toUpperCase() !== i.poCurrency.toUpperCase()
  const extra = unagreed.reduce((n, c) => toDecimalString(add(n, c.amount), 4), '0')
  const shown = compare(totalDelta, '0') !== 0 ? totalDelta : extra
  const sign = compare(shown, '0') < 0 ? '−' : '+'
  const sentence = `${sign}${i.invoice.currency} ${Number(abs(shown)).toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  const status =
    deltas.length ||
    unagreed.length ||
    currencyMismatch ||
    compare(abs(totalDelta), AMOUNT_TOLERANCE) > 0
      ? 'mismatch'
      : 'matched'
  return {
    status,
    lineDeltas: deltas,
    unagreedCharges: unagreed.map((c) => ({ label: c.label, amount: c.amount })),
    totalDelta,
    currencyMismatch,
    sentence,
  }
}
