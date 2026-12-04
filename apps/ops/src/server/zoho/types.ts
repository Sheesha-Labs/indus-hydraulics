/**
 * Zoho Books connector types and errors (S20-T01, ADR-17). The modules Ops reads, the typed errors every caller
 * can tell apart, and the few response shapes it relies on. Nothing here touches the network or the database.
 */
export const ZOHO_MODULES = ['contacts', 'estimates', 'invoices', 'customerpayments'] as const
export type ZohoModule = (typeof ZOHO_MODULES)[number]

export type ZohoMode = 'read_only' | 'write'

export type ZohoErrorCode =
  | 'ZOHO_NOT_CONFIGURED'
  | 'ZOHO_NOT_CONNECTED'
  | 'ZOHO_ORG_NOT_PINNED'
  | 'ZOHO_RATE_LIMITED'
  | 'ZOHO_DAILY_LIMIT'
  | 'ZOHO_AUTH_REVOKED'
  | 'ZOHO_READ_ONLY'
  | 'ZOHO_API'

export class ZohoError extends Error {
  constructor(
    readonly code: ZohoErrorCode,
    message: string,
    /** True when a later attempt may succeed (rate limit, network). */
    readonly retriable = false,
    readonly zohoCode?: number
  ) {
    super(message)
    this.name = 'ZohoError'
  }
}

/** A Zoho list page: the records and whether another page follows. */
export interface ZohoPage<T> {
  items: T[]
  hasMore: boolean
  page: number
}

export interface ZohoOrganisation {
  organization_id: string
  name: string
  currency_code?: string
  is_default_org?: boolean
}

export interface ZohoEstimateRow {
  estimate_id: string
  estimate_number: string
  date?: string
  status?: string
  customer_id?: string
  customer_name?: string
  currency_code?: string
  total?: number
  reference_number?: string
  last_modified_time?: string
}

export interface ZohoEstimateLine {
  line_item_id?: string
  name?: string
  description?: string
  quantity?: number
  rate?: number
  unit?: string
  item_order?: number
}

export interface ZohoInvoiceRow {
  invoice_id: string
  invoice_number: string
  date?: string
  status?: string
  customer_id?: string
  total?: number
  balance?: number
  reference_number?: string
  last_modified_time?: string
}

export interface ZohoCreditNoteRow {
  creditnote_id: string
  creditnote_number: string
  date?: string
  status?: string
  customer_id?: string
  total?: number
  reference_number?: string
  last_modified_time?: string
}

export interface ZohoContactRow {
  contact_id: string
  contact_name: string
  company_name?: string
  contact_type?: string
  email?: string
  website?: string
  tax_reg_no?: string
  country?: string
  last_modified_time?: string
}

export interface ZohoPaymentRow {
  payment_id: string
  payment_number?: string
  date?: string
  amount?: number
  customer_id?: string
  last_modified_time?: string
}

/** Which id and number field each module's rows carry. */
export const MODULE_KEYS: Record<ZohoModule, { id: string; number: string | null; list: string }> =
  {
    contacts: { id: 'contact_id', number: null, list: 'contacts' },
    estimates: { id: 'estimate_id', number: 'estimate_number', list: 'estimates' },
    invoices: { id: 'invoice_id', number: 'invoice_number', list: 'invoices' },
    customerpayments: { id: 'payment_id', number: 'payment_number', list: 'customerpayments' },
  }
