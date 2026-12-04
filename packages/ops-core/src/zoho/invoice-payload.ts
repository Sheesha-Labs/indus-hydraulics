import type { VatTreatment } from '../document/safe'
import { compare, isNegative, isZero, parseDecimal, toDecimalString } from '../money/decimal'

/**
 * The Zoho Books tax invoice and credit note for an issued Ops document (S26-T03, S27-T01; 08-map-integrations
 * §4.3, §4.7). Pure: built from client-side figures only (lines at the client's rates, VAT treatment, the advance
 * deducted), so no supplier, cost or margin can reach Zoho by type.
 *
 * - invoice_number / creditnote_number are our printed numbers verbatim; the push sends
 *   `ignore_auto_number_generation=true` so Zoho never renumbers them (ADR-15: Ops continues Zoho's sequence).
 * - Not in AED: `exchange_rate` is the CBUAE rate of the invoice date (AED per unit), as UAE VAT requires.
 * - The advance already received is a negative line ("Less advance INDUS/PI…") under the advance policy
 *   `negative_line` (setting invoices.advanceDeduction).
 * - A VAT treatment without a mapped Zoho tax id refuses the whole payload: "Fix mapping · retry" (board 205).
 */
export interface ZohoInvoiceLineItem {
  name: string
  description: string
  quantity: number
  rate: number
  item_order: number
  tax_id?: string
}

export interface ZohoInvoicePayload {
  customer_id: string
  invoice_number: string
  reference_number?: string
  date: string
  due_date?: string
  currency_code: string
  exchange_rate?: number
  line_items: ZohoInvoiceLineItem[]
  notes?: string
  terms?: string
}

export interface ZohoCreditNotePayload {
  customer_id: string
  creditnote_number: string
  reference_number?: string
  date: string
  currency_code: string
  exchange_rate?: number
  line_items: ZohoInvoiceLineItem[]
  notes?: string
}

export interface InvoiceForZoho {
  number: string | null
  date: string
  dueDate: string | null
  currency: string
  clientPo: string | null
  vat: VatTreatment
  lines: Array<{ description: string; partNumber?: string | null; qty: string; rate: string }>
  advance: { ref: string | null; amount: string } | null
  notes?: string | null
}

export interface InvoiceZohoContext {
  customerId: string
  taxIds: Partial<Record<VatTreatment, string>>
  /** AED per unit on the invoice date (CBUAE). */
  exchangeRate?: string | null
  terms?: string | null
}

export type ZohoBuild<T> =
  { ok: true; payload: T } | { ok: false; error: string; mapping?: boolean }

const num = (s: string): number => Number(toDecimalString(parseDecimal(s)))

function common(i: InvoiceForZoho, ctx: InvoiceZohoContext) {
  if (!i.number) return { ok: false as const, error: 'The document has no number yet.' }
  if (!ctx.customerId)
    return {
      ok: false as const,
      error: 'The client is not linked to a Zoho contact.',
      mapping: true,
    }
  const currency = i.currency.toUpperCase()
  if (!/^[A-Z]{3}$/.test(currency))
    return { ok: false as const, error: `Unknown currency ${i.currency}.` }
  let exchangeRate: number | undefined
  if (currency !== 'AED') {
    if (!ctx.exchangeRate)
      return { ok: false as const, error: `No CBUAE rate on the document date for ${currency}.` }
    const r = parseDecimal(ctx.exchangeRate)
    if (isZero(r) || isNegative(r))
      return { ok: false as const, error: 'The exchange rate must be positive.' }
    exchangeRate = num(ctx.exchangeRate)
  }
  const taxId = ctx.taxIds[i.vat]
  if (!taxId)
    return {
      ok: false as const,
      error: `Tax rate '${i.vat === 'standard' ? 'Standard 5%' : 'Zero-rated'}' not found in Zoho`,
      mapping: true,
    }
  const items: ZohoInvoiceLineItem[] = []
  for (const l of i.lines) {
    if (compare(l.qty, '0') <= 0) continue
    const description = l.description.trim()
    items.push({
      name: (l.partNumber?.trim() || description).slice(0, 100),
      description: description.slice(0, 2000),
      quantity: num(l.qty),
      rate: num(l.rate),
      item_order: items.length + 1,
      tax_id: taxId,
    })
  }
  if (!items.length) return { ok: false as const, error: 'The document has no line.' }
  return { ok: true as const, number: i.number, currency, exchangeRate, taxId, items }
}

export function buildInvoicePayload(
  i: InvoiceForZoho,
  ctx: InvoiceZohoContext
): ZohoBuild<ZohoInvoicePayload> {
  const c = common(i, ctx)
  if (!c.ok) return c
  const items = [...c.items]
  if (i.advance && compare(i.advance.amount, '0') > 0)
    items.push({
      name: 'Advance received',
      description: `Less advance${i.advance.ref ? ` ${i.advance.ref}` : ''}`,
      quantity: 1,
      rate: -num(i.advance.amount),
      item_order: items.length + 1,
      // The advance was received against a proforma; the deduction carries no VAT of its own.
      tax_id: ctx.taxIds.zero_rated ?? c.taxId,
    })
  return {
    ok: true,
    payload: {
      customer_id: ctx.customerId,
      invoice_number: c.number,
      date: i.date,
      ...(i.dueDate ? { due_date: i.dueDate } : {}),
      currency_code: c.currency,
      ...(c.exchangeRate !== undefined ? { exchange_rate: c.exchangeRate } : {}),
      ...(i.clientPo ? { reference_number: i.clientPo.slice(0, 50) } : {}),
      line_items: items,
      ...(i.notes ? { notes: i.notes.slice(0, 5000) } : {}),
      ...(ctx.terms ? { terms: ctx.terms.slice(0, 10000) } : {}),
    },
  }
}

export function buildCreditNotePayload(
  i: InvoiceForZoho & { invoiceRef: string; reason: string },
  ctx: InvoiceZohoContext
): ZohoBuild<ZohoCreditNotePayload> {
  const c = common({ ...i, advance: null }, ctx)
  if (!c.ok) return c
  return {
    ok: true,
    payload: {
      customer_id: ctx.customerId,
      creditnote_number: c.number,
      reference_number: i.invoiceRef.slice(0, 50),
      date: i.date,
      currency_code: c.currency,
      ...(c.exchangeRate !== undefined ? { exchange_rate: c.exchangeRate } : {}),
      line_items: c.items,
      notes: i.reason.slice(0, 5000),
    },
  }
}
