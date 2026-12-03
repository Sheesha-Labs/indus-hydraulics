import type { ClientSafeQuotation, VatTreatment } from '../document/safe'
import { isNegative, isZero, parseDecimal, toDecimalString } from '../money/decimal'
import { parseIndusQ } from './indus-number'

/**
 * The Zoho Books estimate for an issued quotation (S20-T01, 08-map-integrations §4.3, §4.7). Pure: built only
 * from a ClientSafeQuotation, so no supplier, cost or margin field can reach Zoho by type, and from the mapping
 * the server resolved (the Zoho customer id, tax ids, the CBUAE rate the quotation was priced on).
 *
 * - estimate_number is the quotation's printed number verbatim; a revision keeps its "-R2" (ADR-15). The push
 *   sends `ignore_auto_number_generation=true` so Zoho never renumbers it.
 * - A non-AED quotation carries `exchange_rate` (AED per unit), as UAE VAT requires (§4.7).
 * - Priced lines only. "Price to follow" and "not quoted" lines stay out of the ledger.
 * - A VAT treatment without a mapped Zoho tax id refuses the whole payload ("Fix mapping · retry", board 205).
 */
export interface ZohoEstimateLineItem {
  name: string
  description: string
  quantity: number
  rate: number
  unit: string
  item_order: number
  tax_id?: string
}

export interface ZohoEstimatePayload {
  customer_id: string
  estimate_number: string
  reference_number?: string
  date: string
  currency_code: string
  exchange_rate?: number
  line_items: ZohoEstimateLineItem[]
  discount?: number
  discount_type?: 'entity_level'
  is_discount_before_tax?: boolean
  adjustment?: number
  adjustment_description?: string
  notes?: string
  terms?: string
}

export interface EstimateContext {
  customerId: string
  /** Zoho tax ids by our VAT treatment (board 205 mapping). */
  taxIds: Partial<Record<VatTreatment, string>>
  /** AED per unit of the quotation currency, from the CBUAE rate locked on the quotation. */
  exchangeRate?: string
  terms?: string
}

export type EstimateBuild =
  { ok: true; payload: ZohoEstimatePayload } | { ok: false; error: string }

const num = (s: string): number => Number(toDecimalString(parseDecimal(s)))

export function buildEstimatePayload(q: ClientSafeQuotation, ctx: EstimateContext): EstimateBuild {
  if (!q.number) return { ok: false, error: 'The quotation has no number yet.' }
  if (!parseIndusQ(q.number)) return { ok: false, error: `${q.number} is not an INDUS/Q number.` }
  if (!ctx.customerId) return { ok: false, error: 'The client is not linked to a Zoho contact.' }
  const currency = q.currency.toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: `Unknown currency ${q.currency}.` }
  let exchangeRate: number | undefined
  if (currency !== 'AED') {
    if (!ctx.exchangeRate) return { ok: false, error: `No CBUAE rate locked for ${currency}.` }
    const r = parseDecimal(ctx.exchangeRate)
    if (isZero(r) || isNegative(r))
      return { ok: false, error: 'The exchange rate must be positive.' }
    exchangeRate = num(ctx.exchangeRate)
  }

  const items: ZohoEstimateLineItem[] = []
  for (const line of q.lines) {
    if (line.state !== 'priced' || !line.rate) continue
    let taxId: string | undefined
    if (line.vat) {
      taxId = ctx.taxIds[line.vat]
      if (!taxId)
        return { ok: false, error: `No Zoho tax mapped for ${line.vat.replace('_', ' ')}.` }
    }
    const description = line.description.trim()
    items.push({
      name: (line.partNumber?.trim() || description).slice(0, 100),
      description: description.slice(0, 2000),
      quantity: num(line.qty),
      rate: num(line.rate),
      unit: line.uom,
      item_order: items.length + 1,
      ...(taxId ? { tax_id: taxId } : {}),
    })
  }
  if (items.length === 0) return { ok: false, error: 'The quotation has no priced line.' }

  const payload: ZohoEstimatePayload = {
    customer_id: ctx.customerId,
    estimate_number: q.number,
    date: q.date,
    currency_code: currency,
    line_items: items,
    ...(exchangeRate !== undefined ? { exchange_rate: exchangeRate } : {}),
    ...(q.clientRef ? { reference_number: q.clientRef.slice(0, 50) } : {}),
    ...(q.discount && !isZero(parseDecimal(q.discount))
      ? {
          discount: num(q.discount),
          discount_type: 'entity_level' as const,
          is_discount_before_tax: true,
        }
      : {}),
    ...(q.freight && !isZero(parseDecimal(q.freight))
      ? { adjustment: num(q.freight), adjustment_description: 'Freight' }
      : {}),
    ...(q.notes?.length ? { notes: q.notes.map((n) => `${n.label}: ${n.text}`).join('\n') } : {}),
    ...(ctx.terms ? { terms: ctx.terms } : {}),
  }
  return { ok: true, payload }
}
