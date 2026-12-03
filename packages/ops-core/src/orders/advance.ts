import { addWorkingDays, type CalendarDate } from '../calendar/working-day'
import type { Calendar } from '../followup/cadence'

/**
 * The client's advance (S24-T03, board 40). Pure.
 *
 *   matchAdvancePayment   a payment from Zoho against the open advance proformas: the same client and currency;
 *                         the reference names the PI, the client PO or our quotation (case, spaces and slashes
 *                         ignored); at or above the release percentage it is a match (the shortfall absorbed as bank
 *                         charges, an overpayment flagged), below it a partial; several → ambiguous; else none.
 *                         With one open PI for the client and currency, an unreferenced payment still matches it.
 *   planAdvanceReminders  the request (the OA email itself) and the reminders on working days 7 and 14
 */
export interface PaymentIn {
  amount: number
  currency: string
  reference: string | null
  clientId: string | null
}

export interface OpenAdvance {
  invoiceId: string
  number: string
  clientId: string
  amountDue: number
  currency: string
  clientPoNumber: string | null
  quotationNumber: string | null
}

export type AdvanceMatch =
  | { kind: 'match'; invoiceId: string; pct: number; absorbed: number; overpaid: boolean }
  | { kind: 'partial'; invoiceId: string; pct: number }
  | { kind: 'ambiguous'; invoiceIds: string[] }
  | { kind: 'none'; reason: 'no_open_proforma' | 'currency_differs' | 'no_reference' }

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[\s/\\_-]+/g, '')

function names(ref: string, c: OpenAdvance): boolean {
  const r = norm(ref)
  return [c.number, c.clientPoNumber, c.quotationNumber].some((k) => {
    const n = norm(k)
    return n.length >= 4 && r.includes(n)
  })
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function matchAdvancePayment(
  p: PaymentIn,
  open: readonly OpenAdvance[],
  releasePct: number
): AdvanceMatch {
  const mine = open.filter((c) => !p.clientId || c.clientId === p.clientId)
  if (!mine.length) return { kind: 'none', reason: 'no_open_proforma' }
  const same = mine.filter((c) => c.currency === p.currency)
  if (!same.length) return { kind: 'none', reason: 'currency_differs' }
  const named = p.reference ? same.filter((c) => names(p.reference!, c)) : []
  const pool = named.length ? named : same.length === 1 && p.clientId ? same : []
  if (!pool.length) return { kind: 'none', reason: 'no_reference' }
  if (pool.length > 1) return { kind: 'ambiguous', invoiceIds: pool.map((c) => c.invoiceId) }
  const c = pool[0]!
  const pct = c.amountDue > 0 ? round2((p.amount / c.amountDue) * 100) : 100
  if (pct + 1e-9 < releasePct) return { kind: 'partial', invoiceId: c.invoiceId, pct }
  return {
    kind: 'match',
    invoiceId: c.invoiceId,
    pct,
    absorbed: round2(Math.max(0, c.amountDue - p.amount)),
    overpaid: p.amount > c.amountDue + 0.005,
  }
}

export type AdvanceStep = 'request' | 'reminder_1' | 'reminder_2' | `reminder_${number}`

const toDate = (k: string): CalendarDate => {
  const [y, m, d] = k.split('-').map(Number)
  return { year: y!, month: m!, day: d! }
}
const toKey = (c: CalendarDate) =>
  `${c.year}-${String(c.month).padStart(2, '0')}-${String(c.day).padStart(2, '0')}`

/** Day 0 is the request (the OA and PI email); each later day a reminder, on UAE working days. */
export function planAdvanceReminders(
  piSentOn: string,
  days: readonly number[],
  cal: Calendar
): Array<{ step: AdvanceStep; dueOn: string }> {
  return [...new Set(days)]
    .sort((a, b) => a - b)
    .map((d, i) => ({
      step: (d === 0 ? 'request' : `reminder_${i + (days.includes(0) ? 0 : 1)}`) as AdvanceStep,
      dueOn: toKey(addWorkingDays(toDate(piSentOn), d, cal.country, cal.holidays, cal.weekends)),
    }))
}
