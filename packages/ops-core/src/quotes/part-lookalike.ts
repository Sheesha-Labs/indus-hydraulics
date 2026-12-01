import { lookalikeVariants, partNoNorm } from '../parts/normalise'

/**
 * Asked part vs offered part (S15-T01b, 08 §3, P14). A size match on a different make or a different suffix
 * ("22320 CC/W33" vs "22320 EK") is never the same part; a part number one digit away ("30222" vs "32222") is a
 * look-alike that maps to nothing until a person says so.
 *
 *   same                        same normalised part number, same make (or no make on either side)
 *   same_designation_other_make same normalised part number, a different make
 *   suffix_variant              same base designation, a different suffix (clearance, seal, cage …)
 *   lookalike_digit             one character apart, or a scan look-alike (0/O, 1/I, 5/S …)
 *   different                   anything else
 */
export type PartComparison =
  'same' | 'same_designation_other_make' | 'suffix_variant' | 'lookalike_digit' | 'different'

export function makeNorm(s: string | null | undefined): string {
  return (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Both makes printed and different. "SKF" vs "skf" or a missing make is not a difference. */
export function makesDiffer(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = makeNorm(a)
  const y = makeNorm(b)
  return !!x && !!y && !x.includes(y) && !y.includes(x)
}

/** "22320 CC/W33" → { base: "22320", suffix: "CCW33" }; "6205-2RS" → { base: "6205", suffix: "2RS" }. */
export function splitDesignation(printed: string | null | undefined): {
  base: string
  suffix: string
} {
  const tokens = (printed ?? '')
    .toUpperCase()
    .split(/[\s\-/.]+/)
    .filter(Boolean)
  const i = tokens.findIndex((t) => /\d/.test(t))
  if (i < 0) return { base: partNoNorm(printed), suffix: '' }
  return {
    base: tokens
      .slice(0, i + 1)
      .join('')
      .replace(/[^A-Z0-9]/g, ''),
    suffix: tokens
      .slice(i + 1)
      .join('')
      .replace(/[^A-Z0-9]/g, ''),
  }
}

function oneApart(a: string, b: string): boolean {
  if (a.length !== b.length || a === b) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++diff > 1) return false
  return diff === 1
}

export function compareParts(
  asked: { partNo: string | null; make: string | null },
  offered: { partNo: string | null; make: string | null }
): PartComparison {
  const a = partNoNorm(asked.partNo)
  const o = partNoNorm(offered.partNo)
  if (!a || !o) return 'different'
  const otherMake = makesDiffer(asked.make, offered.make)
  if (a === o) return otherMake ? 'same_designation_other_make' : 'same'
  const sa = splitDesignation(asked.partNo)
  const so = splitDesignation(offered.partNo)
  if (sa.base && sa.base === so.base && sa.suffix !== so.suffix) return 'suffix_variant'
  if (oneApart(a, o) || lookalikeVariants(a).includes(o)) return 'lookalike_digit'
  return 'different'
}

/** EN 10204 inspection documents, weakest first. */
const CERT_RANK: Record<string, number> = { '2.1': 1, '2.2': 2, '3.1': 3, '3.2': 4 }

function certRank(s: string | null | undefined): number | null {
  const m = /\b([23])\s*[.,]\s*([12])\b/.exec(s ?? '')
  return m ? (CERT_RANK[`${m[1]}.${m[2]}`] ?? null) : null
}

/** "EN 10204 3.1" offered against "3.2" asked → true. Unknown on either side → false (nothing to compare). */
export function certificationBelow(
  asked: string | null | undefined,
  offered: string | null | undefined
): boolean {
  const a = certRank(asked)
  const o = certRank(offered)
  return a !== null && o !== null && o < a
}
