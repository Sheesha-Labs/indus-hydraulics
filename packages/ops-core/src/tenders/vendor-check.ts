import { aliasTable, makeKey, normaliseMake } from './makes'

/**
 * One line's offers against the buyer's approved makes (S32-T04, board 175). Listed: the make is on the list.
 * Not listed: it is not, and no listed offer covers the line. Excluded: not listed, but another offer on the same
 * line is listed, so it is left out automatically (coveredBy names that offer). Unknown: no make, or a generic
 * word: a question, never a guess. Without a list for the commodity every offer is listed and the line says so.
 * Pure.
 */
export type VendorResult = 'listed' | 'not_listed' | 'excluded' | 'unknown'

export interface Offer {
  quoteLineId: string
  supplierId: string
  make: string | null
}

export interface OfferCheck extends Offer {
  canonical: string | null
  result: VendorResult
  coveredBy: string | null
}

export interface VendorLineCheck {
  offers: OfferCheck[]
  note: string | null
}

export const NO_LIST_NOTE = 'No approved-make list found; all makes allowed'

export function checkLine(i: {
  approvedMakes: ReadonlyArray<{ make: string; aliases?: readonly string[] }> | null
  offers: readonly Offer[]
  extraAliases?: ReadonlyArray<{ make: string; aliases: readonly string[] }>
}): VendorLineCheck {
  if (!i.approvedMakes || i.approvedMakes.length === 0)
    return {
      note: NO_LIST_NOTE,
      offers: i.offers.map((o) => ({ ...o, canonical: o.make, result: 'listed', coveredBy: null })),
    }
  const aliases = aliasTable([...i.approvedMakes, ...(i.extraAliases ?? [])])
  const listed = new Set(i.approvedMakes.map((m) => makeKey(m.make)))
  const first = i.offers.map((o) => {
    const canonical = normaliseMake(o.make, aliases)
    const result: VendorResult = !canonical
      ? 'unknown'
      : listed.has(makeKey(canonical))
        ? 'listed'
        : 'not_listed'
    return { ...o, canonical, result }
  })
  const cover = first.find((o) => o.result === 'listed')
  return {
    note: null,
    offers: first.map((o) => ({
      ...o,
      result:
        (o.result === 'not_listed' || o.result === 'unknown') && cover ? 'excluded' : o.result,
      coveredBy:
        (o.result === 'not_listed' || o.result === 'unknown') && cover ? cover.quoteLineId : null,
    })),
  }
}
