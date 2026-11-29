import { IDENTITY_STOP_WORDS } from './deny-list'
import { removeInvisible, skeleton } from './homoglyphs'
import {
  compactForMatch,
  digitsOnly,
  matchTokens,
  nameSimilarity,
  normaliseIdentity,
} from './normalise'
import type { Finding, IdentifierKind, IdentityTerm, MatchKind, Surface } from './types'

/**
 * The deterministic matcher (S12-T01a, ADR-13). For each deny term, in this order, the first rule that hits is the
 * finding for that term on that surface:
 *
 *   exact      the term's tokens appear contiguously in the text's tokens ("Sample Client LLC")
 *   ngram      its significant tokens (generic words dropped) appear contiguously ("Sample Client")
 *   digits     a phone's last digits inside any run of digits and separators; a reference or part number with its
 *              punctuation removed, on token boundaries ("SC/PR/0001" = "SC-PR-0001" = "SCPR0001")
 *   exact      an email or domain inside the raw text (a URL, an href), on non-word boundaries
 *   fuzzy      a name of 4+ letters against windows of the same word count, similarity ≥ 0.9
 *   homoglyph  a hit that only exists after look-alikes were folded (Cyrillic а, rn for m, 0 for o)
 *
 * Pure. Every surface is normalised once per call.
 */

export const FUZZY_THRESHOLD = 0.9
const DEFAULT_FUZZY_LEN = 4
const NAME_KINDS: ReadonlySet<IdentifierKind> = new Set([
  'company_name',
  'alias',
  'contact_name',
  'supplier_name',
  'site',
  'vessel',
  'project',
])
const COMPACT_KINDS: ReadonlySet<IdentifierKind> = new Set([
  'client_ref',
  'client_part_no',
  'enquiry_ref',
  'supplier_ref',
  'rfq_ref',
])
const RAW_KINDS: ReadonlySet<IdentifierKind> = new Set([
  'email',
  'domain',
  'supplier_email',
  'supplier_domain',
])

/** Lower case without folding look-alikes or removing accents: the "as typed" form. */
function plainTokens(s: string): string[] {
  const n = removeInvisible(s.normalize('NFKC'))
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
  return matchTokens(n)
}

function runAt(hay: readonly string[], needle: readonly string[], i: number): boolean {
  for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) return false
  return true
}

function indexOfRun(hay: readonly string[], needle: readonly string[]): number {
  if (!needle.length || needle.length > hay.length) return -1
  for (let i = 0; i + needle.length <= hay.length; i++) if (runAt(hay, needle, i)) return i
  return -1
}

const significant = (toks: readonly string[]) => {
  const sig = toks.filter((t) => !IDENTITY_STOP_WORDS.has(t))
  return sig.length ? sig : [...toks]
}

/** A prepared surface: its normalised tokens in the forms the rules compare. */
export interface PreparedText {
  normalised: string
  toks: string[]
  sig: string[]
  plain: string[]
  plainSig: string[]
  skel: string[]
  skelSig: string[]
  /** Tokens joined with nothing, and the offsets where each token starts and ends. */
  compact: { text: string; starts: Set<number>; ends: Set<number> }
  /** Digit runs (phone-like: digits with spaces, dots, dashes, slashes, brackets, a leading +). */
  digitRuns: string[]
  /** NFKC, lower case, invisible characters removed: for addresses and domains. */
  raw: string
}

export function prepareText(text: string): PreparedText {
  const normalised = normaliseIdentity(text)
  const toks = matchTokens(normalised)
  const plain = plainTokens(text)
  const skel = matchTokens(skeleton(normalised))
  let joined = ''
  const starts = new Set<number>()
  const ends = new Set<number>()
  for (const t of toks) {
    starts.add(joined.length)
    joined += t
    ends.add(joined.length)
  }
  const digitRuns = [...text.normalize('NFKC').matchAll(/\+?\d[\d\s().\-/]{4,}\d/g)].map((m) =>
    digitsOnly(m[0])
  )
  return {
    normalised,
    toks,
    sig: significant(toks),
    plain,
    plainSig: significant(plain),
    skel,
    skelSig: significant(skel),
    compact: { text: joined, starts, ends },
    digitRuns,
    raw: removeInvisible(text.normalize('NFKC')).toLowerCase(),
  }
}

function excerptAround(p: PreparedText, window: readonly string[]): string {
  const needle = window.join(' ')
  const at = Math.max(0, p.normalised.indexOf(needle))
  const start = Math.max(0, at - 20)
  return p.normalised.slice(start, start + 60).trim()
}

const WORD_CHAR = /[\p{L}\p{N}_-]/u
const isWord = (c: string | undefined) => !!c && WORD_CHAR.test(c)

/**
 * `needle` in `hay` with no word character on either side. A dot after it counts as a boundary only when it ends
 * the sentence ("…example.") and not when it continues a longer host ("…example.org").
 */
function boundedIncludes(hay: string, needle: string): boolean {
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
    const end = i + needle.length
    const after = hay[end]
    const continues = after === '.' && isWord(hay[end + 1])
    if (!isWord(hay[i - 1]) && !isWord(after) && !continues) return true
  }
  return false
}

/** The last digits that identify a phone in any national or international form. */
function phoneCore(term: string): string {
  const d = digitsOnly(term)
  return d.length >= 8 ? d.slice(-8) : d
}

function matchOne(
  term: IdentityTerm,
  p: PreparedText
): { match: MatchKind; window: string[] } | null {
  const norm = normaliseIdentity(term.term)
  const toks = matchTokens(norm)
  const sig = significant(toks)

  const tokenHit = (): { match: MatchKind; window: string[] } | null => {
    if (indexOfRun(p.toks, toks) >= 0) {
      const asTyped = indexOfRun(p.plain, plainTokens(term.term)) >= 0
      return { match: asTyped ? 'exact' : 'homoglyph', window: toks }
    }
    if (indexOfRun(p.sig, sig) >= 0) {
      const asTyped = indexOfRun(p.plainSig, significant(plainTokens(term.term))) >= 0
      return { match: asTyped ? 'ngram' : 'homoglyph', window: sig }
    }
    return null
  }

  const hit = tokenHit()
  if (hit) return hit

  if (term.kind === 'phone') {
    const core = phoneCore(term.term)
    if (core.length >= 7 && p.digitRuns.some((r) => r.includes(core)))
      return { match: 'digits', window: [core] }
  }

  if (COMPACT_KINDS.has(term.kind) || term.kind === 'cost') {
    const c = compactForMatch(term.term)
    if (c.length >= 5) {
      let from = 0
      for (;;) {
        const i = p.compact.text.indexOf(c, from)
        if (i < 0) break
        if (p.compact.starts.has(i) && p.compact.ends.has(i + c.length))
          return { match: 'digits', window: [c] }
        from = i + 1
      }
    }
  }

  if (RAW_KINDS.has(term.kind)) {
    const needle = term.term.trim().toLowerCase()
    if (needle.length >= 3 && boundedIncludes(p.raw, needle))
      return { match: 'exact', window: toks }
  }

  const minFuzzy = term.minFuzzyLen ?? DEFAULT_FUZZY_LEN
  if (NAME_KINDS.has(term.kind) && minFuzzy > 0 && sig.join('').length >= minFuzzy) {
    const target = sig.join(' ')
    for (let i = 0; i + sig.length <= p.sig.length; i++) {
      const window = p.sig.slice(i, i + sig.length)
      if (nameSimilarity(window.join(' '), target) >= FUZZY_THRESHOLD)
        return { match: 'fuzzy', window }
    }
  }

  // Look-alikes within ASCII: rn for m, 0 for o, 1 or i for l.
  const skelSig = significant(matchTokens(skeleton(norm)))
  if (skelSig.join('').length >= 4 && indexOfRun(p.skelSig, skelSig) >= 0)
    return { match: 'homoglyph', window: sig }

  return null
}

/** Every deny term found in one surface's text (one finding per term). */
export function scanSurface(
  text: string | null | undefined,
  deny: readonly IdentityTerm[],
  where: Surface
): Finding[] {
  if (!text || !deny.length) return []
  const p = prepareText(text)
  const out: Finding[] = []
  for (const term of deny) {
    const hit = matchOne(term, p)
    if (hit)
      out.push({
        term: term.term,
        kind: term.kind,
        where,
        excerpt: excerptAround(p, hit.window),
        match: hit.match,
      })
  }
  return out
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/** Visible text of an HTML body plus the attribute values a reader or a crawler sees (href, src, alt, title, data-*). */
export function htmlToScannable(html: string): string {
  const attrs = [
    ...html.matchAll(
      /\s(?:href|src|alt|title|data-[\w-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi
    ),
  ].map((m) => m[2] ?? m[3] ?? m[4] ?? '')
  const visible = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
  return decodeEntities([visible, ...attrs].join('\n'))
}

export function scanHtml(
  html: string | null | undefined,
  deny: readonly IdentityTerm[]
): Finding[] {
  return html ? scanSurface(htmlToScannable(html), deny, 'body_html') : []
}

/** File names: split on _ - . and camelCase before scanning ("SampleClient_datasheet_v2.pdf"). */
export function scanFileName(name: string, deny: readonly IdentityTerm[]): Finding[] {
  const spaced = name
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
  // The unsplit name too, so "SampleClient" still matches a term written as one word.
  return scanSurface(`${spaced}\n${name}`, deny, 'file_name')
}

/** A research search string (S13): the same rules, surface 'query'. */
export function scanQuery(query: string, deny: readonly IdentityTerm[]): Finding[] {
  return scanSurface(query, deny, 'query')
}
