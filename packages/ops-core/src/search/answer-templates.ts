import { dateWords, groupAmount } from './describe'
import type { TypedQuery } from './query-schema'

/**
 * The answer sentence (board 208), written by code from the rows the typed query returned. Names, dates and
 * amounts come from the rows; nothing here comes from a model.
 */
export interface AnswerRow {
  ref: string
  title: string
  /** A company (client or supplier) when the row has one. */
  who?: string | null
  /** yyyy-mm-dd. */
  date?: string | null
  /** A decimal string and its currency, when the row has an amount this person may see. */
  amount?: { value: string; currency: string } | null
  extra?: string | null
}

const money = (a: { value: string; currency: string }) => `${a.currency} ${groupAmount(a.value, 2)}`

function line(r: AnswerRow): string {
  return [
    r.who,
    r.ref,
    r.amount ? money(r.amount) : null,
    r.date ? dateWords(r.date) : null,
    r.extra,
  ]
    .filter(Boolean)
    .join(', ')
}

const NOUN: Readonly<
  Record<Exclude<TypedQuery['type'], 'unsupported' | 'rfq_coverage'>, [string, string]>
> = {
  supplier_quotes_for_part: ['supplier quote', 'supplier quotes'],
  price_history: ['price', 'prices'],
  quotations: ['quotation', 'quotations'],
  enquiries: ['enquiry', 'enquiries'],
  orders: ['order', 'orders'],
  supplier_rfqs: ['supplier RFQ', 'supplier RFQs'],
  invoices: ['tax invoice', 'tax invoices'],
  suppliers_for: ['supplier', 'suppliers'],
}

export function formatAnswer(q: TypedQuery, rows: readonly AnswerRow[], total?: number): string {
  if (q.type === 'unsupported') return `I can't answer that from the records: ${q.reason}`
  if (q.type === 'rfq_coverage') return '' // written by rfqCoverageAnswer from the coverage facts
  const [one, many] = NOUN[q.type]
  if (rows.length === 0) return `No ${many} match.`
  const n = total ?? rows.length
  const short = q.type === 'supplier_quotes_for_part' && q.limit <= 2 && rows.length <= 2
  const head = short
    ? q.type === 'supplier_quotes_for_part' && q.sort === 'cheapest'
      ? 'Cheapest:'
      : 'Last quoted by'
    : `${n} ${n === 1 ? one : many}${total !== undefined && total > rows.length ? `, the first ${rows.length}` : ''}:`
  return `${head} ${rows.map(line).join('; ')}.`
}
