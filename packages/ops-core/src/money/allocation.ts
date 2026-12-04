import {
  add,
  compare,
  div,
  mul,
  parseDecimal,
  sub,
  toDecimalString,
  type DecimalString,
} from './decimal'

/**
 * Client invoice money (S27-T03, board 203). Pure, exact decimals.
 *   invoiceAllocationState  what remains after the advance and the payments; ≥ shortPaidPct received counts as paid
 *                           for releases (short_paid), the rest is the shortfall
 *   planPaymentReminders    the #31 steps (−7, due, +7, +14 by default) moved to UAE working days, the call task after
 *                           callTaskAfterDays, skipping the steps the invoice's reminder plan turned off
 *   creditHoldDue           a client goes on credit hold when any invoice is N days overdue
 */
export function invoiceAllocationState(i: {
  total: DecimalString
  advanceAllocated: DecimalString
  allocations: readonly DecimalString[]
  shortPaidPct: number
}): {
  remaining: string
  paidPct: string
  status: 'sent' | 'part_paid' | 'short_paid' | 'paid'
  shortBy: string
} {
  const received = i.allocations.reduce((s, a) => add(s, a), parseDecimal(i.advanceAllocated))
  const total = parseDecimal(i.total)
  const remaining = sub(total, received)
  const paidPct = total > 0n ? mul(div(received, total), '100') : parseDecimal('100')
  const status =
    compare(remaining, '0') <= 0
      ? 'paid'
      : compare(received, i.advanceAllocated) === 0
        ? 'sent'
        : compare(paidPct, String(i.shortPaidPct)) >= 0
          ? 'short_paid'
          : 'part_paid'
  return {
    remaining: toDecimalString(remaining < 0n ? 0n : remaining, 2),
    paidPct: toDecimalString(paidPct, 2),
    status,
    shortBy: toDecimalString(remaining < 0n ? 0n : remaining, 2),
  }
}

const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const STEP_KEY: Record<number, 'minus7' | 'due' | 'plus7' | 'plus14'> = {
  [-7]: 'minus7',
  0: 'due',
  7: 'plus7',
  14: 'plus14',
}

/** Next working day on or after the date (Saturday and Sunday off in the UAE; holidays given). */
function workingOnOrAfter(date: string, holidays: ReadonlySet<string>): string {
  let t = Date.parse(`${date}T00:00:00Z`)
  for (;;) {
    const d = new Date(t)
    const dow = d.getUTCDay()
    if (dow !== 0 && dow !== 6 && !holidays.has(iso(t))) return iso(t)
    t += DAY
  }
}

export function planPaymentReminders(i: {
  dueAt: string
  steps: readonly number[]
  callTaskAfterDays: number
  plan: Partial<Record<'minus7' | 'due' | 'plus7' | 'plus14', boolean>>
  holidays?: ReadonlySet<string>
}): Array<{ step: string; dueOn: string }> {
  const h = i.holidays ?? new Set<string>()
  const due = Date.parse(`${i.dueAt}T00:00:00Z`)
  const out = i.steps
    .filter((d) => {
      const k = STEP_KEY[d]
      return !k || i.plan[k] !== false
    })
    .map((d) => ({
      step: d < 0 ? `minus${-d}` : d === 0 ? 'due' : `plus${d}`,
      dueOn: workingOnOrAfter(iso(due + d * DAY), h),
    }))
  return [
    ...out,
    { step: 'call', dueOn: workingOnOrAfter(iso(due + i.callTaskAfterDays * DAY), h) },
  ]
}

export function creditHoldDue(i: {
  invoices: ReadonlyArray<{ number: string | null; dueAt: string | null; status: string }>
  today: string
  days: number
}): { hold: boolean; reason: string | null } {
  const t = Date.parse(`${i.today}T00:00:00Z`)
  const late = i.invoices
    .filter((v) => v.dueAt && ['sent', 'part_paid', 'short_paid', 'overdue'].includes(v.status))
    .map((v) => ({ v, days: Math.floor((t - Date.parse(`${v.dueAt}T00:00:00Z`)) / DAY) }))
    .filter((x) => x.days >= i.days)
    .sort((a, b) => b.days - a.days)
  return late.length
    ? { hold: true, reason: `${late[0]!.v.number ?? 'An invoice'} ${late[0]!.days} days overdue` }
    : { hold: false, reason: null }
}
