/**
 * Board 165 · equivalents (S29-T04). Pure. A pair is stored once (partAId < partBId). The website's cross-references
 * are read at query time and never copied; an Ops decision on the same two parts (accepted, including not
 * equivalent) overrides the website. How a relation is used: equivalent is matched on future enquiries, alternative
 * is offered only with the client's OK and printed as an alternative, not equivalent is never matched ("do not
 * offer").
 */
export type PartRelation = 'equivalent' | 'alternative' | 'not_equivalent'
export type EquivalenceOrigin = 'website' | 'learned' | 'research' | 'manual' | 'import'

export function orderPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a]
}

/** The website's compatibility values (public.CrossRefCompatibility): direct, compatible, superseded_by_us. */
export function relationFromWebsite(compatibility: string): PartRelation {
  return compatibility === 'compatible' ? 'alternative' : 'equivalent'
}

export interface PairRow {
  a: string
  b: string
  relation: PartRelation
  origin: EquivalenceOrigin
  /** Ops rows: accepted or rejected (a rejected Ops row still overrides the website: the person said no). */
  status?: 'accepted' | 'rejected' | 'proposed'
}

export interface EffectivePair {
  a: string
  b: string
  relation: PartRelation
  origin: EquivalenceOrigin
  overridesWebsite: boolean
}

export function unionEquivalents(
  ops: readonly PairRow[],
  website: ReadonlyArray<{ a: string; b: string; compatibility: string }>
): EffectivePair[] {
  const out = new Map<string, EffectivePair>()
  const key = (a: string, b: string) => orderPair(a, b).join('|')
  for (const w of website) {
    const [a, b] = orderPair(w.a, w.b)
    if (a === b) continue
    out.set(key(a, b), {
      a,
      b,
      relation: relationFromWebsite(w.compatibility),
      origin: 'website',
      overridesWebsite: false,
    })
  }
  for (const o of ops) {
    if (o.status === 'proposed') continue
    const [a, b] = orderPair(o.a, o.b)
    const had = out.get(key(a, b))
    out.set(key(a, b), {
      a,
      b,
      // A rejected Ops pair means "not the same part", whatever the website says.
      relation: o.status === 'rejected' ? 'not_equivalent' : o.relation,
      origin: o.origin,
      overridesWebsite: had?.origin === 'website',
    })
  }
  return [...out.values()]
}

export type MatchUse = 'match' | 'offer_with_consent' | 'do_not_offer'

export function matchUsable(relation: PartRelation): MatchUse {
  return relation === 'equivalent'
    ? 'match'
    : relation === 'alternative'
      ? 'offer_with_consent'
      : 'do_not_offer'
}

/** Two stored parts are spelling variants of one part: the same normalised number and brand, or one brand empty. */
export function isSpellingVariant(
  a: { partNoNorm: string; brand: string },
  b: { partNoNorm: string; brand: string }
): boolean {
  return a.partNoNorm === b.partNoNorm && (a.brand === b.brand || !a.brand || !b.brand)
}
