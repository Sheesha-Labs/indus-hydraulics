/**
 * A company document against a tender (S32-T02, board 173 rail): valid through closing and the whole bid-validity
 * window, valid at closing but lapsing while the bid is being evaluated, expired by closing, or with no expiry.
 * Dates are calendar dates (YYYY-MM-DD); pure.
 */
export type DocValidity = 'valid' | 'lapses_during_validity' | 'expired_at_closing' | 'no_expiry'

export interface DocValidityInput {
  /** YYYY-MM-DD, or null for a document without an expiry. */
  expiresAt: string | null
  /** The closing date in the buyer's zone, YYYY-MM-DD. */
  closingDate: string
  /** The last day the bid must stay valid, YYYY-MM-DD; null when the tender states no validity. */
  bidValidUntil: string | null
  /** For the sentence: "90-day". */
  bidValidityDays?: number | null
}

export interface DocValidityResult {
  status: DocValidity
  /** "valid at closing but lapses during the 90-day validity" */
  sentence: string
  /** Days between closing and expiry (negative when it expired before closing). */
  daysAfterClosing: number | null
}

function dayNumber(key: string): number {
  const [y, m, d] = key.split('-').map(Number)
  return Math.round(Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / 86_400_000)
}

/** bidValidUntil when the tender stores it, else the closing date plus the validity days. */
export function bidValidUntilOf(
  closingDate: string,
  stored: string | null,
  bidValidityDays: number | null
): string | null {
  if (stored) return stored
  if (!bidValidityDays) return null
  const d = new Date((dayNumber(closingDate) + bidValidityDays) * 86_400_000)
  return d.toISOString().slice(0, 10)
}

export function validityAgainstTender(i: DocValidityInput): DocValidityResult {
  if (!i.expiresAt)
    return { status: 'no_expiry', sentence: 'has no expiry date', daysAfterClosing: null }
  const after = dayNumber(i.expiresAt) - dayNumber(i.closingDate)
  if (after < 0)
    return {
      status: 'expired_at_closing',
      sentence: 'expires before closing',
      daysAfterClosing: after,
    }
  if (i.bidValidUntil && i.expiresAt < i.bidValidUntil)
    return {
      status: 'lapses_during_validity',
      sentence: `valid at closing but lapses during the ${i.bidValidityDays ? `${i.bidValidityDays}-day ` : ''}validity`,
      daysAfterClosing: after,
    }
  return {
    status: 'valid',
    sentence: 'valid through closing and the bid validity',
    daysAfterClosing: after,
  }
}
