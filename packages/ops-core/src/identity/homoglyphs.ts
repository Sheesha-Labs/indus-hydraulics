/**
 * Look-alike characters folded to Latin before matching (S12-T01a). NFKC already folds full-width forms and
 * ligatures; this table covers what NFKC leaves: Cyrillic and Greek letters that render like Latin ones. Lower-case
 * targets, applied after lower-casing.
 */
export const HOMOGLYPHS: Readonly<Record<string, string>> = {
  // Cyrillic
  а: 'a',
  в: 'b',
  с: 'c',
  ԁ: 'd',
  е: 'e',
  ё: 'e',
  һ: 'h',
  і: 'i',
  ї: 'i',
  ј: 'j',
  к: 'k',
  ӏ: 'l',
  м: 'm',
  н: 'h',
  о: 'o',
  р: 'p',
  ԛ: 'q',
  ѕ: 's',
  т: 't',
  у: 'y',
  ү: 'y',
  х: 'x',
  ԝ: 'w',
  ɡ: 'g',
  // Greek
  α: 'a',
  β: 'b',
  ε: 'e',
  η: 'n',
  ι: 'i',
  κ: 'k',
  ν: 'v',
  ο: 'o',
  ρ: 'p',
  τ: 't',
  υ: 'u',
  χ: 'x',
  ω: 'w',
  ϲ: 'c',
  // Latin look-alikes outside ASCII that NFKC keeps
  ı: 'i',
  ł: 'l',
  ø: 'o',
  đ: 'd',
  ħ: 'h',
  ŀ: 'l',
}

/**
 * The skeleton: characters that are confused by eye even within ASCII (0 and o, 1, l and i, rn and m, vv and w).
 * Applied only to a second form of both the text and the term, so a hit found only this way is reported as
 * 'homoglyph'.
 */
export const SKELETON_PAIRS: ReadonlyArray<readonly [RegExp, string]> = [
  [/rn/g, 'm'],
  [/vv/g, 'w'],
  [/0/g, 'o'],
  [/[1|!]/g, 'l'],
  [/i/g, 'l'],
  [/5/g, 's'],
  [/\$/g, 's'],
]

/** Zero-width and invisible code points (soft hyphen, joiners, direction marks, BOM …): removed outright. */
const INVISIBLE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x00ad, 0x00ad],
  [0x034f, 0x034f],
  [0x061c, 0x061c],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180e, 0x180e],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x2064],
  [0x206a, 0x206f],
  [0xfeff, 0xfeff],
]

export function isInvisible(codePoint: number): boolean {
  return INVISIBLE_RANGES.some(([lo, hi]) => codePoint >= lo && codePoint <= hi)
}

export function removeInvisible(s: string): string {
  let out = ''
  for (const ch of s) if (!isInvisible(ch.codePointAt(0)!)) out += ch
  return out
}

export function foldHomoglyphs(lower: string): string {
  let out = ''
  for (const ch of lower) out += HOMOGLYPHS[ch] ?? ch
  return out
}

export function skeleton(normalised: string): string {
  let s = normalised
  for (const [re, to] of SKELETON_PAIRS) s = s.replace(re, to)
  return s
}
