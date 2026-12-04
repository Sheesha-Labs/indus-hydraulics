import type { TypedQuery } from '@indus/ops-core'

/**
 * Twenty synthetic command-bar questions (S31-T02) and the typed query each should become. Neutral names only.
 * `expect` lists only the fields that must match; anything else the model adds is allowed.
 */
export interface AnswerCase {
  id: string
  question: string
  expect: Partial<TypedQuery> & { type: TypedQuery['type'] }
}

export const ANSWER_CASES: readonly AnswerCase[] = [
  {
    id: 'q01',
    question: 'who quoted 6316-C3 last',
    expect: { type: 'supplier_quotes_for_part', part: '6316-C3', sort: 'newest' },
  },
  {
    id: 'q02',
    question: 'cheapest quote for 6205-2RS?',
    expect: { type: 'supplier_quotes_for_part', part: '6205-2RS', sort: 'cheapest' },
  },
  {
    id: 'q03',
    question: 'who quoted 6316 C3 or equivalents last',
    expect: { type: 'supplier_quotes_for_part', includeEquivalents: true },
  },
  {
    id: 'q04',
    question: 'price history of NJ 2312 ECP',
    expect: { type: 'price_history', part: 'NJ 2312 ECP' },
  },
  {
    id: 'q05',
    question: 'quotes to Sample Client over USD 50k this year',
    expect: {
      type: 'quotations',
      client: 'Sample Client',
      minValue: { amount: 50000, currency: 'USD' },
    },
  },
  {
    id: 'q06',
    question: 'which quotations did we win last month?',
    expect: { type: 'quotations', status: ['won'] },
  },
  {
    id: 'q07',
    question: 'show enquiries from Example Marine',
    expect: { type: 'enquiries', client: 'Example Marine' },
  },
  {
    id: 'q08',
    question: 'list bearing enquiries still in sourcing',
    expect: { type: 'enquiries', stage: ['sourcing'] },
  },
  { id: 'q09', question: 'which orders are late?', expect: { type: 'orders', late: true } },
  {
    id: 'q10',
    question: 'orders for Demo Offshore in production',
    expect: { type: 'orders', client: 'Demo Offshore', stage: ['in_production'] },
  },
  {
    id: 'q11',
    question: 'which suppliers have not replied for 3 days?',
    expect: { type: 'supplier_rfqs', awaitingReplyDays: 3 },
  },
  {
    id: 'q12',
    question: 'RFQs to Example Valve Co',
    expect: { type: 'supplier_rfqs', supplier: 'Example Valve Co' },
  },
  { id: 'q13', question: 'overdue invoices', expect: { type: 'invoices', overdue: true } },
  {
    id: 'q14',
    question: 'what does Sample Client owe us?',
    expect: { type: 'invoices', client: 'Sample Client' },
  },
  {
    id: 'q15',
    question: 'who supplies hydraulic hoses?',
    expect: { type: 'suppliers_for', trade: 'hydraulic hoses' },
  },
  { id: 'q16', question: 'suppliers in Germany', expect: { type: 'suppliers_for', country: 'DE' } },
  { id: 'q17', question: 'what will we sell next quarter?', expect: { type: 'unsupported' } },
  { id: 'q18', question: 'write an email to the client', expect: { type: 'unsupported' } },
  {
    id: 'q19',
    question: 'show me the last 3 quotations',
    expect: { type: 'quotations', limit: 3 },
  },
  {
    id: 'q20',
    question: 'who quoted EX10012 and what did they charge?',
    expect: { type: 'supplier_quotes_for_part', part: 'EX10012' },
  },
  {
    id: 'q21',
    question: "why didn't Example Valve Co get the RFQ for ENQ-2026-0419?",
    expect: { type: 'rfq_coverage', enquiryRef: 'ENQ-2026-0419', supplier: 'Example Valve Co' },
  },
  {
    id: 'q22',
    question: 'did Sample Instruments get line 12 on 0419?',
    expect: { type: 'rfq_coverage', supplier: 'Sample Instruments', lineNo: 12 },
  },
  {
    id: 'q23',
    question: 'who got the RFQs for ENQ-2026-0502',
    expect: { type: 'rfq_coverage', enquiryRef: 'ENQ-2026-0502' },
  },
]
