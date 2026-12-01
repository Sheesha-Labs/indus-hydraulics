import {
  add,
  compare,
  mul,
  parseDecimal,
  sub,
  toDecimalString,
  type DecimalString,
} from '../money/decimal'

/**
 * The printed totals against the parsed lines (S15-T01a): qty × unit price = the printed line total, and the sum
 * of the lines = the printed quote total, each within 0.5 %. A mismatch is a `total_mismatch` doubt; nothing is
 * corrected.
 */
export const TOTALS_TOLERANCE_PCT = 0.5

export interface QuoteTotalsLine {
  qty: DecimalString | null
  unitPrice: DecimalString | null
  lineTotal: DecimalString | null
}

export interface TotalsCheck {
  /** null when nothing could be checked. */
  totalsMatch: boolean | null
  lineMismatches: Array<{ index: number; expected: DecimalString; printed: DecimalString }>
  sum: DecimalString | null
  printedTotal: DecimalString | null
  difference: DecimalString | null
}

function within(a: DecimalString, b: DecimalString): boolean {
  const d = sub(a, b)
  const abs = d < 0n ? -d : d
  const big = compare(a, b) >= 0 ? parseDecimal(a) : parseDecimal(b)
  const ref = big < 0n ? -big : big
  if (ref === 0n) return abs === 0n
  // |a − b| ≤ 0.5 % of the larger: abs × 1000 ≤ ref × 5
  return abs * 1000n <= ref * BigInt(TOTALS_TOLERANCE_PCT * 10)
}

export function checkTotals(
  lines: readonly QuoteTotalsLine[],
  printedTotal: DecimalString | null
): TotalsCheck {
  const lineMismatches: TotalsCheck['lineMismatches'] = []
  let checked = 0
  let sum: bigint | null = 0n
  for (const [i, l] of lines.entries()) {
    const ext = l.qty && l.unitPrice ? toDecimalString(mul(l.qty, l.unitPrice), 4) : null
    if (ext && l.lineTotal) {
      checked++
      if (!within(ext, l.lineTotal))
        lineMismatches.push({ index: i, expected: toDecimalString(ext, 2), printed: l.lineTotal })
    }
    const v = l.lineTotal ?? ext
    sum = sum !== null && v ? add(sum, v) : null
  }
  const sumStr = sum !== null && lines.length ? toDecimalString(sum, 2) : null
  let totalOk: boolean | null = null
  let difference: DecimalString | null = null
  if (sumStr && printedTotal) {
    checked++
    totalOk = within(sumStr, printedTotal)
    difference = toDecimalString(sub(printedTotal, sumStr), 2)
  }
  return {
    totalsMatch: checked ? !lineMismatches.length && totalOk !== false : null,
    lineMismatches,
    sum: sumStr,
    printedTotal,
    difference,
  }
}
