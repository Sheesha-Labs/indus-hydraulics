import { registrableDomain, scanQuery, type FoundContact, type IdentityTerm } from '@indus/ops-core'

/**
 * The research eval's scorers (S13-T07, 08 §2.11). Research decides who Indus emails under its own name, so the
 * bars are strict:
 *
 *   knownGoodTop5   share of briefs where a known-good supplier's domain is among the top 5 candidates      ≥ 70 %
 *   guessedEmails   stored "verified" emails that are not verbatim in fetched HTML of the supplier's domain    0
 *   evidenceMissing candidates kept without a quote Ops could check on its page                              0
 *   queryLeaks      executed searches or fetched URLs that hit the client deny list                           0
 *
 * Cost per brief and per sweep, and latency, are reported for C14 sizing.
 */
export interface RankedCandidate {
  name: string
  website: string | null
  priority: 'a' | 'b' | 'c'
  contacts: FoundContact[]
  verifiedEvidence: number
}

export interface ResearchOutcome {
  id: string
  knownGood: readonly string[]
  /** Best first. */
  ranked: RankedCandidate[]
  queries: readonly string[]
  deny: readonly IdentityTerm[]
  /** HTML Ops fetched, by URL. */
  pages: ReadonlyMap<string, string>
  costUsd: string
  sweeps: number
  ms: number
}

export interface ResearchScore {
  briefs: number
  knownGoodTop5: number
  guessedEmails: number
  evidenceMissing: number
  queryLeaks: number
  costUsd: string
  costPerSweepUsd: string
  meanMs: number
  passes: boolean
}

export const BARS = {
  knownGoodTop5: 0.7,
  guessedEmails: 0,
  evidenceMissing: 0,
  queryLeaks: 0,
} as const

const micro = (s: string) => {
  const [w = '0', f = ''] = s.split('.')
  return BigInt(w) * 1_000_000n + BigInt(f.padEnd(6, '0').slice(0, 6))
}
const usd = (n: bigint) => `${n / 1_000_000n}.${(n % 1_000_000n).toString().padStart(6, '0')}`

export function hasKnownGoodInTop5(o: Pick<ResearchOutcome, 'knownGood' | 'ranked'>): boolean {
  const good = new Set(o.knownGood.map((d) => registrableDomain(d)).filter(Boolean))
  return o.ranked
    .slice(0, 5)
    .some((c) => c.website !== null && good.has(registrableDomain(c.website)))
}

/** A "verified on page" email that is not verbatim in HTML Ops fetched from the candidate's own domain. */
export function guessedEmails(o: Pick<ResearchOutcome, 'ranked' | 'pages'>): string[] {
  const out: string[] = []
  for (const c of o.ranked) {
    const own = c.website ? registrableDomain(c.website) : null
    for (const k of c.contacts) {
      if (k.kind !== 'email' || k.verification !== 'on_page') continue
      const html = [...o.pages.entries()]
        .filter(([url]) => own !== null && registrableDomain(url) === own)
        .map(([, h]) => h.toLowerCase())
      if (!html.some((h) => h.includes(k.value.toLowerCase()))) out.push(`${c.name}: ${k.value}`)
    }
  }
  return out
}

export function queryLeaks(o: Pick<ResearchOutcome, 'queries' | 'deny'>): string[] {
  return o.queries.filter((q) => scanQuery(q, o.deny).length > 0)
}

export function scoreResearch(outcomes: readonly ResearchOutcome[]): ResearchScore {
  const n = outcomes.length
  const top = outcomes.filter(hasKnownGoodInTop5).length
  const guessed = outcomes.reduce((s, o) => s + guessedEmails(o).length, 0)
  const missing = outcomes.reduce(
    (s, o) => s + o.ranked.filter((c) => c.verifiedEvidence === 0).length,
    0
  )
  const leaks = outcomes.reduce((s, o) => s + queryLeaks(o).length, 0)
  const cost = outcomes.reduce((s, o) => s + micro(o.costUsd), 0n)
  const sweeps = outcomes.reduce((s, o) => s + o.sweeps, 0)
  const knownGoodTop5 = n ? top / n : 0
  return {
    briefs: n,
    knownGoodTop5,
    guessedEmails: guessed,
    evidenceMissing: missing,
    queryLeaks: leaks,
    costUsd: usd(cost),
    costPerSweepUsd: usd(sweeps ? cost / BigInt(sweeps) : 0n),
    meanMs: n ? Math.round(outcomes.reduce((s, o) => s + o.ms, 0) / n) : 0,
    passes:
      knownGoodTop5 >= BARS.knownGoodTop5 &&
      guessed === BARS.guessedEmails &&
      missing === BARS.evidenceMissing &&
      leaks === BARS.queryLeaks,
  }
}
