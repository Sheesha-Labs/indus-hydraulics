import {
  add,
  compare,
  parseDecimal,
  toDecimalString,
  type DecimalString,
  type Fixed,
} from './decimal'

/**
 * Money overview figures (S27-T02, board 202). Pure, exact decimals, AED.
 *   ageBuckets    receivables per client: current, 1-30, 31-60, 61-90, 90+ days past due
 *   cashForecast  four weeks of money in (invoices by due date shifted by the client's usual delay) and out (supplier
 *                 payments by expected date); nothing before today, nothing without a date
 */
export type AgeBucket = 'current' | '1_30' | '31_60' | '61_90' | '90_plus'
export const AGE_BUCKETS: readonly AgeBucket[] = ['current', '1_30', '31_60', '61_90', '90_plus']

export function ageBuckets(
  rows: ReadonlyArray<{
    clientId: string
    clientName: string
    bucket: AgeBucket
    outstandingAed: DecimalString | null
  }>
): Array<{
  clientId: string
  clientName: string
  buckets: Record<AgeBucket, string>
  total: string
}> {
  const by = new Map<string, { clientName: string; b: Record<AgeBucket, Fixed> }>()
  for (const r of rows) {
    const e = by.get(r.clientId) ?? {
      clientName: r.clientName,
      b: { current: 0n, '1_30': 0n, '31_60': 0n, '61_90': 0n, '90_plus': 0n },
    }
    if (r.outstandingAed !== null) e.b[r.bucket] = add(e.b[r.bucket], r.outstandingAed)
    by.set(r.clientId, e)
  }
  return [...by.entries()]
    .map(([clientId, e]) => {
      const total = AGE_BUCKETS.reduce<Fixed>((s, k) => add(s, e.b[k]), 0n)
      return {
        clientId,
        clientName: e.clientName,
        buckets: Object.fromEntries(
          AGE_BUCKETS.map((k) => [k, toDecimalString(e.b[k], 2)])
        ) as Record<AgeBucket, string>,
        total: toDecimalString(total, 2),
      }
    })
    .sort((a, b) => compare(b.total, a.total))
}

const DAY = 86_400_000
export function cashForecast(i: {
  today: string
  weeks: number
  inflows: ReadonlyArray<{ amountAed: DecimalString; due: string | null; delayDays: number }>
  outflows: ReadonlyArray<{ amountAed: DecimalString; on: string | null }>
}): Array<{ week: number; from: string; in: string; out: string }> {
  const t0 = Date.parse(`${i.today}T00:00:00Z`)
  const weeks = Array.from({ length: i.weeks }, (_, n) => ({
    in: 0n as Fixed,
    out: 0n as Fixed,
    from: new Date(t0 + n * 7 * DAY).toISOString().slice(0, 10),
  }))
  const slot = (ms: number) => {
    const w = Math.floor((Math.max(ms, t0) - t0) / (7 * DAY))
    return w < i.weeks ? weeks[w]! : null
  }
  for (const f of i.inflows) {
    if (!f.due) continue
    const s = slot(Date.parse(`${f.due}T00:00:00Z`) + f.delayDays * DAY)
    if (s) s.in = add(s.in, f.amountAed)
  }
  for (const f of i.outflows) {
    if (!f.on) continue
    const s = slot(Date.parse(`${f.on}T00:00:00Z`))
    if (s) s.out = add(s.out, f.amountAed)
  }
  return weeks.map((w, n) => ({
    week: n + 1,
    from: w.from,
    in: toDecimalString(w.in, 2),
    out: toDecimalString(w.out, 2),
  }))
}

/** Money expected in the next N days (the Today KPI). */
export function cashInDays(forecast: ReadonlyArray<{ in: string }>, weeks = 1): string {
  return toDecimalString(
    forecast.slice(0, weeks).reduce<Fixed>((s, w) => add(s, w.in), parseDecimal('0')),
    2
  )
}
