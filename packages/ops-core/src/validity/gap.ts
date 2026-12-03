/**
 * Supplier prices that lapse before our quotation (S23-T05, board 65). For each supplier quote a quotation is priced
 * from: its lines, its validity and the gap in calendar days to our validity date; the hold status decides how it
 * reads ("7 days short", "Asked 2 Dec", "Extended to 20 Dec", "Refused", "Max validity 30 days"). Pure.
 */
export type HoldStatus = 'none' | 'asked' | 'extended' | 'refused' | 'max_validity'

export interface SourceQuote {
  supplierQuoteId: string
  supplier: string
  ref: string | null
  validUntil: string | null
  holdStatus: HoldStatus
  holdRequestedAt: string | null
  maxValidityDays: number | null
  lineNos: number[]
}

export type GapStatus =
  'ok' | 'short' | 'extended' | 'asked' | 'refused' | 'max_validity' | 'unknown'

export interface GapRow extends SourceQuote {
  gapDays: number
  status: GapStatus
  label: string
}

export interface ValidityGap {
  ourUntil: string
  rows: GapRow[]
  short: GapRow[]
  earliest: { supplier: string; validUntil: string; daysBefore: number } | null
  linesAtRisk: number[]
  pricedLines: number
}

const DAY = 86_400_000
const days = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY)
const short = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })

export function validityGap(
  ourUntil: string,
  quotes: readonly SourceQuote[],
  pricedLines: number
): ValidityGap {
  const rows: GapRow[] = quotes.map((q) => {
    if (!q.validUntil) return { ...q, gapDays: 0, status: 'unknown', label: 'Validity not stated' }
    const gap = days(q.validUntil, ourUntil)
    if (gap <= 0)
      return {
        ...q,
        gapDays: 0,
        status: q.holdStatus === 'extended' ? 'extended' : 'ok',
        label:
          q.holdStatus === 'extended'
            ? `Extended to ${short(q.validUntil)}`
            : `Valid to ${short(q.validUntil)}`,
      }
    const status: GapStatus =
      q.holdStatus === 'asked'
        ? 'asked'
        : q.holdStatus === 'refused'
          ? 'refused'
          : q.holdStatus === 'max_validity'
            ? 'max_validity'
            : 'short'
    const label =
      status === 'asked'
        ? `Asked ${q.holdRequestedAt ? short(q.holdRequestedAt.slice(0, 10)) : ''} · ${gap} days short`.replace(
            '  ',
            ' '
          )
        : status === 'refused'
          ? `Refused · ${gap} days short`
          : status === 'max_validity'
            ? `Max validity ${q.maxValidityDays ?? '?'} days · ${gap} days short`
            : `${gap} day${gap === 1 ? '' : 's'} short`
    return { ...q, gapDays: gap, status, label }
  })
  const shortRows = rows.filter((r) => r.gapDays > 0)
  const first = [...shortRows].sort((a, b) =>
    (a.validUntil ?? '').localeCompare(b.validUntil ?? '')
  )[0]
  return {
    ourUntil,
    rows,
    short: shortRows,
    earliest: first?.validUntil
      ? { supplier: first.supplier, validUntil: first.validUntil, daysBefore: first.gapDays }
      : null,
    linesAtRisk: [...new Set(shortRows.flatMap((r) => r.lineNos))].sort((a, b) => a - b),
    pricedLines,
  }
}

/** Board 65's banner sentence. */
export function expirySentence(g: ValidityGap, number: string | null): string | null {
  if (!g.earliest) return null
  return `${number ?? 'This quotation'} is valid to ${short(g.ourUntil)}, but prices on ${g.linesAtRisk.length} of its ${g.pricedLines} priced lines expire earlier. The earliest is ${g.earliest.supplier} on ${short(g.earliest.validUntil)}, ${g.earliest.daysBefore} day${g.earliest.daysBefore === 1 ? '' : 's'} before.`
}
