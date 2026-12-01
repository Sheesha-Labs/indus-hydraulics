import { div, toDecimalString, type DecimalString } from '../money/decimal'

/**
 * Price basis (S15-T01a, board 143 "Price ambiguity"): a price printed per set, pair, reel or metre. The printed
 * value is never changed; a per-piece figure is derived next to it with a sentence that shows both:
 * "EUR 1.385,00 per set of 2 → 692.50 per piece".
 */
export const PRICE_BASES = [
  'piece',
  'set',
  'pair',
  'metre',
  'reel',
  'kg',
  'lot',
  'unknown',
] as const
export type PriceBasis = (typeof PRICE_BASES)[number]

/** How many pieces a basis holds when the document gives no count: a pair is 2; everything else needs a count. */
export function piecesPer(basis: PriceBasis, basisQty: DecimalString | null): DecimalString | null {
  if (basisQty && Number(basisQty) > 0) return basisQty
  if (basis === 'pair') return '2'
  if (basis === 'piece') return '1'
  return null
}

export interface PerPiece {
  /** The derived per-piece price, 2 dp; null when the basis has no count (a lot, a reel with no length …). */
  perPiece: DecimalString | null
  conversionNote: string | null
  /** True when a person must decide (board 143 price_basis_conversion). */
  needsDecision: boolean
}

export function toPerPiece(args: {
  value: DecimalString
  printed: string
  currency: string | null
  basis: PriceBasis
  basisQty: DecimalString | null
}): PerPiece {
  if (args.basis === 'piece' || args.basis === 'unknown')
    return { perPiece: args.value, conversionNote: null, needsDecision: false }
  if (args.basis === 'metre' || args.basis === 'kg')
    // A price per metre or per kg is a price per unit of measure: the line's UoM decides, not a division.
    return { perPiece: null, conversionNote: null, needsDecision: false }
  const pieces = piecesPer(args.basis, args.basisQty)
  const ccy = args.currency ? `${args.currency} ` : ''
  const of = args.basisQty ? ` of ${trim(args.basisQty)}` : ''
  if (!pieces)
    return {
      perPiece: null,
      conversionNote: `${ccy}${args.printed} per ${args.basis}${of}: pieces per ${args.basis} not stated`,
      needsDecision: true,
    }
  const per = toDecimalString(div(args.value, pieces), 2)
  return {
    perPiece: per,
    conversionNote: `${ccy}${args.printed} per ${args.basis}${of} → ${per} per piece`,
    needsDecision: true,
  }
}

function trim(d: DecimalString): string {
  return d.includes('.') ? d.replace(/\.?0+$/, '') : d
}
