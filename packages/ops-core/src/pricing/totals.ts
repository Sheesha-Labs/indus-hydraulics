import { mul, round, toDecimalString, type DecimalString } from '../money/decimal'
import { documentTotals, lineAmount, type DocTotals } from '../document/totals'
import { VAT_STANDARD_RATE } from '../vat/vat-rows'

/**
 * Quotation totals (S17-T01, board 154, 156, 161). The arithmetic is the document's (`documentTotals` and
 * `vatRows`, S11): one home for VAT. This maps the quotation's VAT treatment onto per-line VAT:
 *
 *   export_zero_rated   every line 0%
 *   local_standard      every line 5% (UAE standard rate, law not a setting)
 *   mixed               goods 0%, local services 5%, per line (a line's own treatment; goods by default)
 *
 * Price-to-follow and not-quoted lines contribute nothing and are listed. Line amounts are qty × rate, 2 dp
 * half-up; VAT on the subtotal per treatment, 2 dp half-up; quoting a non-AED currency with VAT also gives the VAT
 * in AED at the snapshot rate (161, "as UAE law requires").
 */
export type QuoteVatTreatment = 'export_zero_rated' | 'local_standard' | 'mixed'
export type QuoteLineStatus = 'priced' | 'price_to_follow' | 'not_quoted'

export interface PricingTotalsLine {
  qty: DecimalString
  rate: DecimalString | null
  status: QuoteLineStatus
  /** Only read in mixed mode. */
  vatTreatment?: 'export_zero_rated' | 'local_standard' | null
}

export interface QuoteTotals {
  subtotal: DecimalString
  vat: DecimalString
  total: DecimalString
  vatAed: DecimalString | null
  lines: { amount: DecimalString | null; taxPct: DecimalString; taxAmount: DecimalString | null }[]
  unpriced: number[]
  doc: DocTotals
}

export function lineVatPct(
  treatment: QuoteVatTreatment,
  line: Pick<PricingTotalsLine, 'vatTreatment'>
): DecimalString {
  const local =
    treatment === 'local_standard' ||
    (treatment === 'mixed' && line.vatTreatment === 'local_standard')
  return local ? toDecimalString(mul(VAT_STANDARD_RATE, '100'), 2) : '0.00'
}

export function quoteTotals(i: {
  lines: readonly PricingTotalsLine[]
  currency: string
  vatTreatment: QuoteVatTreatment
  fxToAed?: DecimalString | null
}): QuoteTotals {
  const lines = i.lines.map((l) => {
    const amount = l.status === 'priced' && l.rate !== null ? lineAmount(l.qty, l.rate) : null
    const taxPct = lineVatPct(i.vatTreatment, l)
    return {
      amount,
      taxPct,
      taxAmount:
        amount === null
          ? null
          : toDecimalString(round(mul(amount, toDecimalString(mul(taxPct, '0.01'))), 2), 2),
    }
  })
  const doc = documentTotals({
    lines: lines.map((l) => ({
      amount: l.amount,
      vat: l.taxPct === '0.00' ? ('zero_rated' as const) : ('standard' as const),
    })),
    currency: i.currency,
    ...(i.fxToAed && i.currency !== 'AED' ? { aedRate: i.fxToAed } : {}),
  })
  return {
    subtotal: doc.subTotal,
    vat: doc.vat,
    total: doc.total,
    vatAed: doc.vatAed,
    lines,
    unpriced: i.lines.flatMap((l, n) => (l.status === 'priced' && l.rate !== null ? [] : [n])),
    doc,
  }
}
