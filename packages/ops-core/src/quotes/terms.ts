import { parsePrintedDate } from '../intake/dates'
import { mul, toDecimalString, type DecimalString } from '../money/decimal'
import type { DecimalConvention } from '../money/parse'
import { parsePrintedDecimal } from '../money/printed'

/**
 * Header and line terms of a supplier quote read by code (S15-T01a): lead time, stock, validity, packing and
 * freight included or not, weight, volume, HS code. The printed text is always kept beside these; a term code
 * cannot read is null, never a guess.
 */
export type StockReading = 'ex_stock' | 'production' | 'unknown'

/** "ex-stock" → 0 days, ex_stock; "6-8 weeks" → 56 days (the later end), production; "10 working days" → 14. */
export function parseLeadTime(text: string | null | undefined): {
  days: number | null
  stock: StockReading
} {
  const t = (text ?? '').toLowerCase()
  if (!t.trim()) return { days: null, stock: 'unknown' }
  if (/\b(ex[\s-]?stock|in stock|from stock|available now|immediate(ly)?)\b/.test(t))
    return { days: 0, stock: 'ex_stock' }
  const m =
    /(\d+)(?:\s*(?:-|–|to)\s*(\d+))?\s*(working days?|business days?|days?|weeks?|wks?|months?)/.exec(
      t
    )
  if (!m) return { days: null, stock: 'unknown' }
  const n = Number(m[2] ?? m[1])
  const unit = m[3]!
  const days = /week|wk/.test(unit)
    ? n * 7
    : /month/.test(unit)
      ? n * 30
      : /working|business/.test(unit)
        ? Math.ceil((n * 7) / 5)
        : n
  return { days, stock: 'production' }
}

/** "30 days" → 30; "valid until 15 Dec 2026" → that date; "2 weeks" → 14. */
export function parseValidity(
  text: string | null | undefined,
  anchor: Date
): { days: number | null; until: string | null } {
  const t = (text ?? '').trim()
  if (!t) return { days: null, until: null }
  const d = /(\d+)\s*(days?|weeks?|months?)\b/i.exec(t)
  if (d && !/\b(until|till|up to|through|expires?)\b/i.test(t)) {
    const n = Number(d[1])
    const unit = d[2]!.toLowerCase()
    return {
      days: unit.startsWith('week') ? n * 7 : unit.startsWith('month') ? n * 30 : n,
      until: null,
    }
  }
  const date = parsePrintedDate(
    t.replace(/^.*?\b(until|till|up to|through|expires?( on)?)\b/i, ''),
    anchor
  )
  if (date && !date.ambiguous) return { days: null, until: date.date }
  return { days: null, until: null }
}

/** Packing / freight: "included", "inclusive", "FOC" → true; "extra", "excluded", "at actual" → false. */
export function includedFlag(text: string | null | undefined): boolean | null {
  const t = (text ?? '').toLowerCase()
  if (!t.trim()) return null
  if (
    /\b(not included|excluded|exclusive|extra|additional|at actuals?|to be charged|chargeable)\b/.test(
      t
    )
  )
    return false
  if (/\b(included|inclusive|incl\.?|foc|free)\b/.test(t)) return true
  return null
}

const KG_PER: Record<string, string> = {
  kg: '1',
  kgs: '1',
  g: '0.001',
  t: '1000',
  mt: '1000',
  ton: '1000',
  tons: '1000',
  lbs: '0.4536',
  lb: '0.4536',
}

/** "12,5 kg" → "12.5" (kg); a value without a unit or an unknown unit → null. */
export function parseWeightKg(
  text: string | null | undefined,
  convention: DecimalConvention
): DecimalString | null {
  const m = /([\d.,\s]+)\s*(kgs?|g|mt|t|tons?|lbs?)(?![a-z])/i.exec(text ?? '')
  if (!m) return null
  const v = parsePrintedDecimal(m[1]!.trim(), convention)
  const f = KG_PER[m[2]!.toLowerCase()]
  return v && f ? toDecimalString(mul(v, f), 3).replace(/\.?0+$/, '') || '0' : null
}

/** "0,04 m3", "0.04 cbm", "0.04 m³" → "0.04" (m³). */
export function parseVolumeM3(
  text: string | null | undefined,
  convention: DecimalConvention
): DecimalString | null {
  const m = /([\d.,\s]+)\s*(m3|m³|cbm|cu\.?\s?m)(?![a-z0-9])/i.exec(text ?? '')
  if (!m) return null
  return parsePrintedDecimal(m[1]!.trim(), convention)
}

/** An HS code as printed, digits and dots only, 6 to 12 digits; anything else → null. */
export function parseHsCode(text: string | null | undefined): string | null {
  const m = /\b(\d{4}[.\s]?\d{2}(?:[.\s]?\d{2}){0,3})\b/.exec(text ?? '')
  if (!m) return null
  const digits = m[1]!.replace(/\D/g, '')
  return digits.length >= 6 && digits.length <= 12 ? m[1]!.replace(/\s/g, '.') : null
}
