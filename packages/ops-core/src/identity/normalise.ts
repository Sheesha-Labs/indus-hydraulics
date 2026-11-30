import { foldHomoglyphs, removeInvisible } from './homoglyphs'

/**
 * Matching forms (S12-T01a). Everything the identifier check compares goes through normaliseIdentity:
 *
 *   NFKC (full-width forms, ligatures) → invisible characters removed → lower case → look-alikes folded to Latin →
 *   accents removed → every non-letter, non-digit to a space → spaces collapsed.
 *
 * So "Ｓａｍｐｌｅ", "Sämple", "Sаmple" (Cyrillic а) and "S<zero-width space>ample" all become "sample", and "SC/PR-0001"
 * becomes "sc pr 0001".
 */
export function normaliseIdentity(s: string): string {
  const folded = foldHomoglyphs(removeInvisible(s.normalize('NFKC')).toLowerCase())
  return folded
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/**
 * Tokens of a normalised string. A run of three or more single letters ("s a m p l e") is also joined into one
 * token, so letter-spaced names are still words.
 */
export function matchTokens(normalised: string): string[] {
  const raw = normalised ? normalised.split(' ') : []
  const out: string[] = []
  let run: string[] = []
  const flush = () => {
    if (run.length >= 3) out.push(run.join(''))
    else out.push(...run)
    run = []
  }
  for (const t of raw) {
    if (t.length === 1 && /\p{L}/u.test(t)) run.push(t)
    else {
      flush()
      out.push(t)
    }
  }
  flush()
  return out
}

/** Every contiguous window of n tokens. */
export function tokenWindows(list: readonly string[], n: number): string[][] {
  const out: string[][] = []
  for (let i = 0; i + n <= list.length; i++) out.push(list.slice(i, i + n))
  return out
}

/** The digits of a string, in order. */
export function digitsOnly(s: string): string {
  return s.replace(/\D+/g, '')
}

/** Letters and digits only, lower case: "SC/PR-0001" → "scpr0001". */
export function compactForMatch(s: string): string {
  return normaliseIdentity(s).replace(/ /g, '')
}

/** Edit distance with adjacent transpositions (optimal string alignment): "reyes" → "reyse" is one edit. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let before: number[] = []
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let d = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d = Math.min(d, before[j - 2]! + 1)
      cur[j] = d
    }
    before = prev
    prev = cur
  }
  return prev[b.length]!
}

/** 1 − distance / longer length: 1 is identical. */
export function nameSimilarity(a: string, b: string): number {
  const longer = Math.max(a.length, b.length)
  return longer === 0 ? 1 : 1 - levenshtein(a, b) / longer
}
