import { partNoNorm } from '../parts/normalise'

/**
 * Price history flags (S20-T02b, board 120, ADR-12). A flagged value is resolved by choosing an interpretation,
 * never retyped; the printed string is kept. Pure.
 *
 *   readings       "1.240,00" (decimal comma) · "1,240.00" · "1.240" (ambiguous: 1.24 or 1240) · "124,00"
 *   decimal slip   a unit price about 10× or 0.1× the peer median of the same part
 *   look-alike     two part numbers the same after removing spaces, dashes and case ("6316-C3" / "6316 C3")
 *   set vs piece   a line priced per set, kit, pair or pack among peers priced per piece
 */
export interface PriceReading {
  /** Plain decimal string. */
  value: string
  reading: 'as printed' | 'decimal comma' | 'dot as thousands'
}

/** Every plausible reading of a printed price; one reading means it is not ambiguous. */
export function priceReadings(printed: string): PriceReading[] {
  const s = printed.replace(/[^\d.,-]/g, '')
  if (!s || !/\d/.test(s)) return []
  const lastDot = s.lastIndexOf('.')
  const lastComma = s.lastIndexOf(',')
  if (lastDot >= 0 && lastComma >= 0) {
    return lastComma > lastDot
      ? [{ value: s.replace(/\./g, '').replace(',', '.'), reading: 'decimal comma' }]
      : [{ value: s.replace(/,/g, ''), reading: 'as printed' }]
  }
  if (lastComma >= 0) {
    const after = s.length - lastComma - 1
    // "124,00" or "1,5": a decimal comma; "1,240": thousands.
    return after === 3 && (s.match(/,/g) ?? []).length >= 1 && !/^0,/.test(s)
      ? [{ value: s.replace(/,/g, ''), reading: 'as printed' }]
      : [{ value: s.replace(',', '.'), reading: 'decimal comma' }]
  }
  if (lastDot >= 0) {
    const after = s.length - lastDot - 1
    const dots = (s.match(/\./g) ?? []).length
    if (dots > 1) return [{ value: s.replace(/\./g, ''), reading: 'dot as thousands' }]
    if (after === 3 && !/^0\./.test(s))
      return [
        { value: s, reading: 'as printed' },
        { value: s.replace('.', ''), reading: 'dot as thousands' },
      ]
    return [{ value: s, reading: 'as printed' }]
  }
  return [{ value: s, reading: 'as printed' }]
}

function median(values: readonly number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b)
  if (!v.length) return null
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2
}

/** About 10× or 0.1× the peers' median (between 6× and 15×, or the inverse). Needs at least two peers. */
export function decimalSlip(unit: number, peers: readonly number[]): 'high' | 'low' | null {
  if (peers.length < 2 || !(unit > 0)) return null
  const m = median(peers)
  if (!m) return null
  const ratio = unit / m
  if (ratio >= 6 && ratio <= 15) return 'high'
  if (ratio <= 1 / 6 && ratio >= 1 / 15) return 'low'
  return null
}

/** Two printed part numbers that are the same part after normalising (and are not already identical). */
export function lookAlike(a: string, b: string): boolean {
  if (a.trim().toUpperCase() === b.trim().toUpperCase()) return false
  const na = partNoNorm(a)
  return na.length >= 3 && na === partNoNorm(b)
}

const SET_WORDS = /\b(set|sets|kit|kits|pair|pairs|pack|packs|pk|pkt|box|lot)\b/i

/** The line is priced per set (or kit, pair, pack) while its peers are per piece. */
export function perSetVsPiece(
  line: { uom?: string | null; description?: string | null },
  peerUoms: readonly string[]
): boolean {
  const mine = SET_WORDS.test(line.uom ?? '') || SET_WORDS.test(line.description ?? '')
  if (!mine) return false
  const pieces = peerUoms.filter((u) =>
    /^(pc|pcs|piece|pieces|ea|each|no|nos|unit|units)$/i.test(u.trim())
  )
  return pieces.length > 0 && pieces.length >= peerUoms.length / 2
}

export interface PriceFlags {
  ask: Array<'decimal' | 'same_part' | 'per_set'>
  readings?: PriceReading[]
  slip?: 'high' | 'low'
  lookAlikeOf?: string
}

/** The flags one observed price carries against its peers. */
export function priceFlags(input: {
  printed: string
  unit: number
  peers: readonly number[]
  partNumber?: string | null
  otherPartNumbers?: readonly string[]
  uom?: string | null
  description?: string | null
  peerUoms?: readonly string[]
}): PriceFlags {
  const ask: PriceFlags['ask'] = []
  const readings = priceReadings(input.printed)
  const slip = decimalSlip(input.unit, input.peers)
  if (readings.length > 1 || slip) ask.push('decimal')
  const twin = input.partNumber
    ? input.otherPartNumbers?.find((o) => lookAlike(input.partNumber!, o))
    : undefined
  if (twin) ask.push('same_part')
  if (
    perSetVsPiece(
      { uom: input.uom ?? null, description: input.description ?? null },
      input.peerUoms ?? []
    )
  )
    ask.push('per_set')
  return {
    ask,
    ...(readings.length > 1 || slip ? { readings } : {}),
    ...(slip ? { slip } : {}),
    ...(twin ? { lookAlikeOf: twin } : {}),
  }
}
