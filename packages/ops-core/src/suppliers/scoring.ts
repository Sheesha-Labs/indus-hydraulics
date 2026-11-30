/**
 * Scoring known suppliers for one trade group (S12-T03, action #10). Copied from the website's
 * procurement/supplier-scoring.ts and adapted to Ops: tiers, supplier types, line cards, past quotes,
 * responsiveness over the last twelve months and the enquiry's own destination. Pure; deterministic; every point
 * carries a short reason a person can read ("quoted 3 of 4 · same day").
 *
 * Hard filters come first and are never scored: a blocked supplier, a supplier with no verified contact (a
 * directory listing or a website form is not a contact), and a supplier that cannot certify what the line demands.
 */
export type ScoringSupplierType =
  | 'manufacturer'
  | 'principal'
  | 'oem'
  | 'distributor'
  | 'stockist'
  | 'trader'
  | 'local_shop'
  | 'forwarder'
  | 'marketplace'
  | 'unknown'

export type ScoringTier = 'contact_only' | 'trial' | 'approved' | 'principal' | 'blocked'

export interface SupplierFacts {
  supplierId: string
  name: string
  type: ScoringSupplierType
  tier: ScoringTier
  country: string | null
  /** The currency the supplier quotes in, when known (JPY for a Japanese maker). */
  quotesCurrency: string | null
  lineCardMatches: ReadonlyArray<{ tradeId: string | null; brand: string | null }>
  pastQuotes: ReadonlyArray<{ partNoNorm: string | null; tradeId: string | null; quotedAt: string }>
  /** RFQs sent to the supplier in the last twelve months. */
  recipientsLast12m: ReadonlyArray<{
    sentAt: string
    repliedAt: string | null
    quoted: boolean
    excludedFromStats: boolean
  }>
  hasVerifiedContact: boolean
  certifications: readonly string[]
}

export interface GroupNeed {
  tradeId: string | null
  tradeName: string
  brands: readonly string[]
  partNos: readonly string[]
  requiredCerts: readonly string[]
  destinationCountry: string
}

/** Weights sum to 100. Line-card evidence first: a supplier that lists the trade or the brand is the best start. */
export const SHORTLIST_WEIGHTS = {
  brand: 20,
  trade: 20,
  pastPart: 15,
  pastTrade: 10,
  replyRate: 10,
  replySpeed: 5,
  typeFit: 5,
  geography: 10,
  tier: 5,
} as const

export type ScoreComponent = keyof typeof SHORTLIST_WEIGHTS

const TYPE_FIT: Record<ScoringSupplierType, number> = {
  manufacturer: 1,
  principal: 1,
  oem: 1,
  distributor: 0.9,
  stockist: 0.8,
  trader: 0.5,
  local_shop: 0.4,
  forwarder: 0,
  marketplace: 0.2,
  unknown: 0.4,
}

const TIER_FIT: Record<Exclude<ScoringTier, 'blocked'>, number> = {
  principal: 1,
  approved: 0.9,
  trial: 0.6,
  contact_only: 0.4,
}

/** GCC and near neighbours ship to the UAE fastest; established exporters next. */
const NEAR = new Set(['AE', 'SA', 'OM', 'QA', 'KW', 'BH', 'IN'])
const MID = new Set(['DE', 'IT', 'TR', 'CN', 'GB', 'FR', 'ES', 'NL', 'JP', 'KR', 'US'])

export const EXCLUDED_BLOCKED = 'Blocked: not asked.'
export const EXCLUDED_NO_CONTACT = 'No verified contact. Add one on the supplier page first.'

export interface ScoredCandidate {
  supplierId: string
  name: string
  score: number
  components: Record<ScoreComponent, number>
  reasons: string[]
  excluded: string | null
}

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')
const DAY = 86_400_000

/** Replies of the last twelve months, withdrawn RFQs left out. */
export function replyRecord(f: SupplierFacts): {
  asked: number
  quoted: number
  medianDays: number | null
} {
  const rows = f.recipientsLast12m.filter((r) => !r.excludedFromStats)
  const days = rows
    .filter((r) => r.repliedAt)
    .map((r) => (Date.parse(r.repliedAt!) - Date.parse(r.sentAt)) / DAY)
    .sort((a, b) => a - b)
  const mid = days.length
    ? days.length % 2
      ? days[(days.length - 1) / 2]!
      : (days[days.length / 2 - 1]! + days[days.length / 2]!) / 2
    : null
  return { asked: rows.length, quoted: rows.filter((r) => r.quoted).length, medianDays: mid }
}

/** Reply rate damped with +2 so one lucky reply does not outrank a long record (as the original). */
export function replyRateScore(asked: number, quoted: number): number {
  if (asked <= 0) return 0.3
  return Math.min(1, Math.max(0, Math.min(quoted, asked) / (asked + 2)))
}

export function replySpeedScore(medianDays: number | null): number {
  if (medianDays === null) return 0.3
  if (medianDays < 1) return 1
  if (medianDays <= 2) return 0.8
  if (medianDays <= 5) return 0.5
  return 0.2
}

export function geographyFit(country: string | null, destination: string): number {
  if (!country) return 0.3
  const c = country.toUpperCase()
  if (c === destination.toUpperCase()) return 1
  if (NEAR.has(c)) return 0.8
  if (MID.has(c)) return 0.5
  return 0.3
}

export function scoreCandidate(f: SupplierFacts, need: GroupNeed): ScoredCandidate {
  const base = { supplierId: f.supplierId, name: f.name }
  const zero = Object.fromEntries(Object.keys(SHORTLIST_WEIGHTS).map((k) => [k, 0])) as Record<
    ScoreComponent,
    number
  >
  if (f.tier === 'blocked')
    return { ...base, score: 0, components: zero, reasons: [], excluded: EXCLUDED_BLOCKED }
  if (!f.hasVerifiedContact)
    return { ...base, score: 0, components: zero, reasons: [], excluded: EXCLUDED_NO_CONTACT }
  const held = new Set(f.certifications.map((c) => c.toLowerCase()))
  const missing = need.requiredCerts.filter((c) => !held.has(c.toLowerCase()))
  if (missing.length)
    return {
      ...base,
      score: 0,
      components: zero,
      reasons: [],
      excluded: `Cannot certify ${missing.join(', ')}.`,
    }

  const brands = new Set(need.brands.map((b) => b.toLowerCase()))
  const brandCard = f.lineCardMatches.find((m) => m.brand && brands.has(m.brand.toLowerCase()))
  const tradeCard = need.tradeId ? f.lineCardMatches.some((m) => m.tradeId === need.tradeId) : false
  const parts = new Set(need.partNos.map(norm))
  const pastPart = f.pastQuotes.find((q) => q.partNoNorm && parts.has(norm(q.partNoNorm)))
  const pastTrade = need.tradeId ? f.pastQuotes.filter((q) => q.tradeId === need.tradeId).length : 0
  const rec = replyRecord(f)
  const local = !!f.country && f.country.toUpperCase() === need.destinationCountry.toUpperCase()

  const components: Record<ScoreComponent, number> = {
    brand: brandCard ? 1 : 0,
    trade: tradeCard ? 1 : 0,
    pastPart: pastPart ? 1 : 0,
    pastTrade: Math.min(1, pastTrade / 3),
    replyRate: replyRateScore(rec.asked, rec.quoted),
    replySpeed: replySpeedScore(rec.medianDays),
    typeFit: TYPE_FIT[f.type],
    geography: geographyFit(f.country, need.destinationCountry),
    tier: TIER_FIT[f.tier],
  }
  const score =
    Math.round(
      (Object.keys(SHORTLIST_WEIGHTS) as ScoreComponent[]).reduce(
        (n, k) => n + components[k] * SHORTLIST_WEIGHTS[k],
        0
      ) * 100
    ) / 100

  // Reasons in order of what they contributed; at most three.
  const speed =
    rec.medianDays === null
      ? null
      : rec.medianDays < 1
        ? 'same day'
        : `${Math.round(rec.medianDays)} day${Math.round(rec.medianDays) === 1 ? '' : 's'}`
  const candidates: Array<{ weight: number; text: string }> = []
  if (rec.asked > 0)
    candidates.push({
      weight:
        components.replyRate * SHORTLIST_WEIGHTS.replyRate +
        components.replySpeed * SHORTLIST_WEIGHTS.replySpeed,
      text: `quoted ${rec.quoted} of ${rec.asked}${speed ? ` · ${speed}` : ''}`,
    })
  if (brandCard)
    candidates.push({
      weight: SHORTLIST_WEIGHTS.brand + 0.5,
      text: `lists ${brandCard.brand} on line card`,
    })
  else if (tradeCard)
    candidates.push({ weight: SHORTLIST_WEIGHTS.trade, text: `${need.tradeName} on line card` })
  if (pastPart)
    candidates.push({
      weight: SHORTLIST_WEIGHTS.pastPart,
      text: `quoted ${pastPart.partNoNorm} before`,
    })
  else if (pastTrade)
    candidates.push({
      weight: components.pastTrade * SHORTLIST_WEIGHTS.pastTrade,
      text: `${pastTrade} past quote${pastTrade === 1 ? '' : 's'} in ${need.tradeName}`,
    })
  if (local) candidates.push({ weight: SHORTLIST_WEIGHTS.geography - 0.5, text: 'local stock' })
  const reasons = candidates
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3)
    .map((c) => c.text)
  return {
    ...base,
    score,
    components,
    reasons: reasons.length ? reasons : [`${f.tier.replace('_', ' ')} supplier`],
    excluded: null,
  }
}
