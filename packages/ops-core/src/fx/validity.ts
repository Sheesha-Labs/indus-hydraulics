/**
 * A quote's validity against the client's decision date (S15-T02, board 146), in calendar days as drawn:
 * "Covers", "Expires 10 days early", "1 day short" (the last for a gap of one or two days).
 */
export type ValidityCoverage =
  | { kind: 'covers' }
  | { kind: 'early'; days: number; label: string }
  | { kind: 'short'; days: number; label: string }
  | { kind: 'unknown'; label: string }

const day = (k: string) =>
  Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)))

export function validityCoverage(args: {
  validUntil: string | null
  decisionDate: string | null
}): ValidityCoverage {
  if (!args.validUntil || !args.decisionDate)
    return { kind: 'unknown', label: 'No date to compare' }
  const gap = Math.round((day(args.decisionDate) - day(args.validUntil)) / 86_400_000)
  if (gap <= 0) return { kind: 'covers' }
  if (gap <= 2)
    return { kind: 'short', days: gap, label: `${gap} day${gap === 1 ? '' : 's'} short` }
  return { kind: 'early', days: gap, label: `Expires ${gap} days early` }
}

/** A validity printed in days runs from the quote date. */
export function validUntilOf(quoteDate: string | null, validityDays: number | null): string | null {
  if (!quoteDate || validityDays === null) return null
  const d = new Date(day(quoteDate) + validityDays * 86_400_000)
  return d.toISOString().slice(0, 10)
}
