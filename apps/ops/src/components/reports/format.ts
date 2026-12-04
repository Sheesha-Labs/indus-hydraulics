/** Report money and people formatting (S33). Pure. */

/** "USD 61,410"; compact "USD 312k" / "USD 1.28m" for KPI tiles. */
export function reportMoney(ccy: string, n: number | null | undefined, compact = false): string {
  if (n == null || !Number.isFinite(n)) return '—'
  const sign = n < 0 ? '−' : ''
  const a = Math.abs(n)
  if (compact && a >= 1_000_000) return `${ccy} ${sign}${trim(a / 1_000_000, 2)}m`
  if (compact && a >= 10_000) return `${ccy} ${sign}${Math.round(a / 1000)}k`
  return `${ccy} ${sign}${Math.round(a).toLocaleString('en-US')}`
}

const trim = (n: number, dp: number) => n.toFixed(dp).replace(/\.?0+$/, '')

/** "Krishan B." from a full name; the name itself when it has one word. */
export function shortName(name: string | null | undefined): string {
  if (!name) return '—'
  const parts = name.trim().split(/\s+/)
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]![0]}.` : parts[0]!
}

/** "Krishan · KB" for a heatmap column. */
export function personColumn(name: string, initials: string): string {
  return `${name.trim().split(/\s+/)[0]} · ${initials}`
}
