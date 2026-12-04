import type { TypedQuery } from './query-schema'

/**
 * The "Query it ran" line (board 208): the typed query in plain words, with what code resolved (a company's
 * aliases, a part's spellings). Pure.
 */
export interface QueryResolved {
  client?: { name: string; aliases: readonly string[] } | null
  supplier?: { name: string; aliases: readonly string[] } | null
  /** Every spelling of the part searched, the typed one first. */
  partForms?: readonly string[]
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function dateWords(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number]
  return `${d} ${MONTHS[m - 1]} ${y}`
}

/** "50000" → "50,000"; "1234.5" → "1,234.50". Decimal strings only, no floats. */
export function groupAmount(value: string | number, dp = 0): string {
  const s = typeof value === 'number' ? value.toFixed(dp) : value
  const neg = s.startsWith('-')
  const [int = '0', frac = ''] = s.replace('-', '').split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const f = dp > 0 ? `.${(frac + '0'.repeat(dp)).slice(0, dp)}` : ''
  return `${neg ? '-' : ''}${grouped}${f}`
}

function who(
  label: string,
  r: { name: string; aliases: readonly string[] } | null | undefined,
  typed?: string
) {
  if (r)
    return `${label} = ${r.name}${r.aliases.length ? ` (+ ${r.aliases.slice(0, 2).join(', ')})` : ''}`
  return typed ? `${label} = ${typed}` : null
}

function partWords(
  typed: string,
  forms: readonly string[] | undefined,
  equivalents: boolean
): string {
  const others = (forms ?? []).filter((f) => f !== typed)
  const incl = others.length ? ` (incl. ${others.slice(0, 3).join(', ')})` : ''
  return `part = ${typed}${incl}${equivalents ? ' · with equivalents' : ''}`
}

export function describeQuery(q: TypedQuery, r: QueryResolved = {}): string {
  const parts: Array<string | null> = []
  const range = (from?: string, to?: string) => {
    if (from) parts.push(`date ≥ ${dateWords(from)}`)
    if (to) parts.push(`date ≤ ${dateWords(to)}`)
  }
  switch (q.type) {
    case 'supplier_quotes_for_part':
      parts.push('supplier quotes', partWords(q.part, r.partForms, q.includeEquivalents))
      parts.push(who('supplier', r.supplier, q.supplier))
      parts.push(q.sort === 'newest' ? 'newest first' : 'cheapest first')
      break
    case 'price_history':
      parts.push(
        'price history',
        partWords(q.part, r.partForms, q.includeEquivalents),
        'newest first'
      )
      break
    case 'quotations':
      parts.push('quotations', who('client', r.client, q.client))
      if (q.status?.length) parts.push(`status = ${q.status.join(' or ')}`)
      if (q.minValue) parts.push(`value ≥ ${q.minValue.currency} ${groupAmount(q.minValue.amount)}`)
      range(q.dateFrom, q.dateTo)
      break
    case 'enquiries':
      parts.push('enquiries', who('client', r.client, q.client))
      if (q.stage?.length) parts.push(`stage = ${q.stage.join(' or ')}`)
      if (q.trade) parts.push(`trade = ${q.trade}`)
      range(q.dateFrom, q.dateTo)
      break
    case 'orders':
      parts.push('orders', who('client', r.client, q.client))
      if (q.stage?.length) parts.push(`stage = ${q.stage.join(' or ')}`)
      if (q.late) parts.push('late only')
      break
    case 'supplier_rfqs':
      parts.push('supplier RFQs', who('supplier', r.supplier, q.supplier))
      if (q.awaitingReplyDays !== undefined)
        parts.push(`no reply for ≥ ${q.awaitingReplyDays} days`)
      if (q.trade) parts.push(`trade = ${q.trade}`)
      break
    case 'invoices':
      parts.push('tax invoices', who('client', r.client, q.client))
      if (q.overdue) parts.push('overdue only')
      range(q.dateFrom, q.dateTo)
      break
    case 'suppliers_for':
      parts.push('suppliers')
      if (q.trade) parts.push(`trade = ${q.trade}`)
      if (q.part) parts.push(partWords(q.part, r.partForms, false))
      if (q.country) parts.push(`country = ${q.country}`)
      break
    case 'rfq_coverage':
      return [
        `RFQ coverage · enquiry = ${q.enquiryRef.toUpperCase()}`,
        q.supplier ? who('supplier', r.supplier, q.supplier) : null,
        q.lineNo != null ? `line ${q.lineNo}` : null,
      ]
        .filter(Boolean)
        .join(' · ')
    case 'unsupported':
      return `not a question this can answer: ${q.reason}`
  }
  parts.push(`limit ${q.limit}`)
  return parts.filter(Boolean).join(' · ')
}
