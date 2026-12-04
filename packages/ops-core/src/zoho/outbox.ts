/**
 * The Zoho push outbox rules (S27-T01, board 205; ADR-17). Pure.
 *
 *   classifyZohoFailure   mapping (a tax, item, account or contact Zoho does not know), auth (401, revoked token),
 *                         rate_limit (429, code 1070, the daily allowance), validation (any other 4xx) or unknown
 *   nextAttemptDelayMs    1 min, 5 min, 30 min, 2 h, then null: the item stops in `error` and waits for a person.
 *                         Mapping and validation errors never retry by themselves ("Fix mapping · retry")
 *   zohoContentHash       a stable hash input over what a person would call the content of a pushed document
 *                         (lines, totals, dates, notes, terms): an edit made in Zoho changes it and is flagged,
 *                         never overwritten
 *   zohoDiff              the fields that differ between what Ops pushed and what Zoho now holds
 */
export type ZohoErrorKind = 'mapping' | 'auth' | 'rate_limit' | 'validation' | 'unknown'
export type PushItemStatus =
  'queued' | 'waiting_undo' | 'pushing' | 'done' | 'error' | 'paused' | 'skipped'

export function classifyZohoFailure(e: {
  code?: string | null
  zohoCode?: number | null
  status?: number | null
  message?: string | null
  mapping?: boolean
}): ZohoErrorKind {
  if (e.mapping) return 'mapping'
  const msg = (e.message ?? '').toLowerCase()
  if (e.code === 'ZOHO_AUTH_REVOKED' || e.code === 'ZOHO_NOT_CONNECTED' || e.status === 401)
    return 'auth'
  if (
    e.code === 'ZOHO_RATE_LIMITED' ||
    e.code === 'ZOHO_DAILY_LIMIT' ||
    e.status === 429 ||
    e.zohoCode === 1070
  )
    return 'rate_limit'
  if (/\b(tax|item|account|contact|customer)\b.*\b(not found|does not exist|invalid)\b/.test(msg))
    return 'mapping'
  if (e.code === 'ZOHO_READ_ONLY') return 'auth'
  if (e.status && e.status >= 400 && e.status < 500) return 'validation'
  return 'unknown'
}

const STEPS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000]

/** The wait before attempt `attempts + 1`, or null when the item must wait for a person. */
export function nextAttemptDelayMs(attempts: number, kind: ZohoErrorKind): number | null {
  if (kind === 'mapping' || kind === 'validation') return null
  if (kind === 'auth') return null
  return STEPS_MS[attempts] ?? null
}

export interface ZohoContent {
  date?: string | null | undefined
  due_date?: string | null | undefined
  reference_number?: string | null | undefined
  currency_code?: string | null | undefined
  total?: number | string | null | undefined
  notes?: string | null | undefined
  terms?: string | null | undefined
  line_items?:
    | Array<{
        description?: string | null | undefined
        name?: string | null | undefined
        quantity?: number | string | null | undefined
        rate?: number | string | null | undefined
      }>
    | null
    | undefined
}

const n = (v: number | string | null | undefined) =>
  v === null || v === undefined || v === '' ? '' : Number(v).toFixed(2)
const t = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim()

/** A canonical string of the content; hash it to compare. Order of keys and whitespace never matter. */
export function zohoContentKey(c: ZohoContent): string {
  return JSON.stringify({
    date: t(c.date),
    due: t(c.due_date),
    ref: t(c.reference_number),
    ccy: t(c.currency_code),
    total: n(c.total),
    notes: t(c.notes),
    terms: t(c.terms),
    lines: (c.line_items ?? []).map((l) => [t(l.name), t(l.description), n(l.quantity), n(l.rate)]),
  })
}

export interface ZohoDiffRow {
  field: string
  ours: string
  theirs: string
}

export function zohoDiff(ours: ZohoContent, theirs: ZohoContent): ZohoDiffRow[] {
  const rows: ZohoDiffRow[] = []
  const cmp = (field: string, a: string, b: string) => {
    if (a !== b) rows.push({ field, ours: a, theirs: b })
  }
  cmp('Date', t(ours.date), t(theirs.date))
  cmp('Due date', t(ours.due_date), t(theirs.due_date))
  cmp('Reference', t(ours.reference_number), t(theirs.reference_number))
  cmp('Currency', t(ours.currency_code), t(theirs.currency_code))
  cmp('Notes', t(ours.notes), t(theirs.notes))
  cmp('Terms', t(ours.terms), t(theirs.terms))
  const a = ours.line_items ?? []
  const b = theirs.line_items ?? []
  if (a.length !== b.length) cmp('Lines', `${a.length} lines`, `${b.length} lines`)
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i]!
    const y = b[i]!
    cmp(`Line ${i + 1} description`, t(x.description), t(y.description))
    cmp(`Line ${i + 1} quantity`, n(x.quantity), n(y.quantity))
    cmp(`Line ${i + 1} rate`, n(x.rate), n(y.rate))
  }
  if (ours.total !== undefined && theirs.total !== undefined)
    cmp('Total', n(ours.total), n(theirs.total))
  return rows
}
