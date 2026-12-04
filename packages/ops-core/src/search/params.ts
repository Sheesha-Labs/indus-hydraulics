import { z } from 'zod'
import type { QueryResolved } from './describe'
import type { TypedQuery } from './query-schema'

/**
 * Board 209's state, all in the URL (S31-T03): the text, one or more record types (or emails / attachments), a date
 * range, a client or supplier (company ids), statuses, a mailbox, a minimum value. `canonicalise` gives one stable
 * string for equal searches, which is what a saved search stores and re-runs (never a model call).
 */
export const SEARCH_TYPES = [
  'enquiry',
  'quotation',
  'supplier_rfq',
  'supplier_quote',
  'order',
  'supplier_po',
  'claim',
  'company',
  'contact',
  'part',
  'tender',
  'document',
  'emails',
  'attachments',
] as const
export type SearchType = (typeof SEARCH_TYPES)[number]

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const uuid = z.string().regex(/^[0-9a-f-]{36}$/i)

export const searchParamsSchema = z.object({
  q: z.string().trim().max(300).default(''),
  type: z.array(z.enum(SEARCH_TYPES)).max(SEARCH_TYPES.length).optional(),
  dateFrom: iso.optional(),
  dateTo: iso.optional(),
  client: uuid.optional(),
  supplier: uuid.optional(),
  status: z
    .array(z.string().regex(/^[a-z_]{2,40}$/))
    .max(10)
    .optional(),
  mailbox: z.enum(['sales', 'purchase']).optional(),
  minValue: z.number().nonnegative().optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  cursor: z.string().max(40).optional(),
})
export type SearchParams = z.infer<typeof searchParamsSchema>

const ARRAY_KEYS = ['type', 'status'] as const

/** Sorted keys and arrays, empties and the cursor dropped: equal searches give equal strings. */
export function canonicalise(p: SearchParams): string {
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(p).sort()) {
    if (key === 'cursor') continue
    const v = (p as Record<string, unknown>)[key]
    if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) continue
    out[key] = Array.isArray(v) ? [...new Set(v as string[])].sort() : v
  }
  return JSON.stringify(out)
}

/** URL query string (arrays repeat the key), in canonical order. */
export function toSearchQuery(p: SearchParams, patch: Partial<SearchParams> = {}): string {
  const merged = { ...p, ...patch } as SearchParams
  const canon = JSON.parse(canonicalise(merged)) as Record<string, unknown>
  const u = new URLSearchParams()
  for (const [k, v] of Object.entries(canon)) {
    if (Array.isArray(v)) for (const x of v) u.append(k, String(x))
    else u.set(k, String(v))
  }
  if (merged.cursor) u.set('cursor', merged.cursor)
  return u.toString()
}

/** From Next's searchParams record (a key may repeat). Invalid parts are dropped, never thrown. */
export function fromSearchRecord(r: Record<string, string | string[] | undefined>): SearchParams {
  const one = (k: string) =>
    Array.isArray(r[k]) ? (r[k] as string[])[0] : (r[k] as string | undefined)
  const many = (k: string) =>
    r[k] === undefined ? undefined : Array.isArray(r[k]) ? (r[k] as string[]) : [r[k] as string]
  const raw: Record<string, unknown> = {
    q: one('q') ?? '',
    type: many('type'),
    dateFrom: one('dateFrom'),
    dateTo: one('dateTo'),
    client: one('client'),
    supplier: one('supplier'),
    status: many('status'),
    mailbox: one('mailbox'),
    minValue: one('minValue') !== undefined ? Number(one('minValue')) : undefined,
    currency: one('currency'),
    cursor: one('cursor'),
  }
  const out: Record<string, unknown> = { q: '' }
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined) continue
    const field = searchParamsSchema.shape[k as keyof typeof searchParamsSchema.shape]
    const ok = field.safeParse(v)
    if (ok.success) out[k] = ok.data
  }
  return searchParamsSchema.parse(out)
}

/** A typed query as search filters (the question's "See all"). */
export function fromTypedQuery(
  q: TypedQuery,
  r: QueryResolved & { clientId?: string; supplierId?: string },
  text: string
): SearchParams {
  const base: SearchParams = { q: text }
  switch (q.type) {
    case 'quotations':
      return {
        ...base,
        q: '',
        type: ['quotation'],
        ...(r.clientId ? { client: r.clientId } : {}),
        ...(q.dateFrom ? { dateFrom: q.dateFrom } : {}),
        ...(q.dateTo ? { dateTo: q.dateTo } : {}),
        ...(q.minValue ? { minValue: q.minValue.amount, currency: q.minValue.currency } : {}),
      }
    case 'enquiries':
      return {
        ...base,
        q: '',
        type: ['enquiry'],
        ...(r.clientId ? { client: r.clientId } : {}),
        ...(q.dateFrom ? { dateFrom: q.dateFrom } : {}),
        ...(q.dateTo ? { dateTo: q.dateTo } : {}),
      }
    case 'orders':
      return { ...base, q: '', type: ['order'], ...(r.clientId ? { client: r.clientId } : {}) }
    case 'invoices':
      return { ...base, q: '', type: ['document'], ...(r.clientId ? { client: r.clientId } : {}) }
    case 'supplier_rfqs':
      return {
        ...base,
        q: '',
        type: ['supplier_rfq'],
        ...(r.supplierId ? { supplier: r.supplierId } : {}),
      }
    case 'supplier_quotes_for_part':
    case 'price_history':
      return { ...base, q: q.part, type: ['part', 'supplier_quote'] }
    case 'suppliers_for':
      return { ...base, q: q.part ?? q.trade ?? '', type: ['company'] }
    case 'rfq_coverage':
      return { ...base, q: q.enquiryRef, type: ['supplier_rfq'] }
    case 'unsupported':
      return base
  }
}
