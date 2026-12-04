/**
 * Make names for the approved-make check (S32-T04, board 175). A make as offered ("SKF Gulf FZE", "s.k.f.") is
 * compared with the buyer's list on a canonical form: case, punctuation, spaces and corporate suffixes stripped,
 * then an alias table (from the approved_make rows and the `tenders.make_aliases` setting; no maker list lives in
 * code). Generic words ("Unbranded", "Generic", "OEM equivalent") are no make at all. Pure.
 */
const GENERIC = new Set([
  'unbranded',
  'generic',
  'oem',
  'oemequivalent',
  'equivalent',
  'nobrand',
  'na',
  'any',
  'anymake',
  'asperoem',
  'china',
  'local',
])

const SUFFIXES = [
  'fze',
  'fzco',
  'fzc',
  'fzllc',
  'llc',
  'ltd',
  'limited',
  'gmbh',
  'ag',
  'sa',
  'spa',
  'srl',
  'bv',
  'nv',
  'inc',
  'corp',
  'corporation',
  'co',
  'company',
  'plc',
  'pvt',
  'private',
  'group',
  'international',
  'intl',
  'gulf',
  'middleeast',
  'me',
]

export function makeKey(raw: string): string {
  let words = raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  while (words.length > 1 && SUFFIXES.includes(words.at(-1)!)) words = words.slice(0, -1)
  return words.join('')
}

/** alias key → canonical make, built from `{ make, aliases[] }` rows (the canonical maps to itself). */
export function aliasTable(
  rows: ReadonlyArray<{ make: string; aliases?: readonly string[] }>
): Map<string, string> {
  const t = new Map<string, string>()
  for (const r of rows) {
    t.set(makeKey(r.make), r.make)
    for (const a of r.aliases ?? []) t.set(makeKey(a), r.make)
  }
  return t
}

/** The canonical make for an offer, the offered words themselves when no alias knows them, or null (generic). */
export function normaliseMake(
  raw: string | null | undefined,
  aliases: ReadonlyMap<string, string>
): string | null {
  if (!raw || !raw.trim()) return null
  const k = makeKey(raw)
  if (!k || GENERIC.has(k)) return null
  return aliases.get(k) ?? raw.trim()
}

/** "bearings" → "bearing", so a list's commodity finds the lines it covers. */
export function commodityStem(word: string): string {
  const w = word.toLowerCase().trim()
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`
  if (w.endsWith('ches') || w.endsWith('shes') || w.endsWith('xes')) return w.slice(0, -2)
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

/** The commodity of a line by its words: every stem of the commodity appears in the description. */
export function lineMatchesCommodity(description: string, commodity: string): boolean {
  const text = description.toLowerCase()
  const stems = commodity
    .split(/[^a-z0-9]+/i)
    .filter((w) => w.length > 2)
    .map(commodityStem)
  return stems.length > 0 && stems.every((s) => text.includes(s))
}
