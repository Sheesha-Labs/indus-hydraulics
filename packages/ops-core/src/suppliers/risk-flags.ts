import { registrableDomain } from '../directory/domains'
import { RISK_FLAG_KINDS, type RiskFlag, type RiskFlagKind } from './research'

/**
 * Deterministic risk flags for a research candidate (S13-T01, board 124). Every flag names the page that shows
 * it; a flag without an evidence URL is dropped, never shown. A model-judged flag (a spec sheet copied from
 * another maker) is accepted only with both a URL and a quote.
 */
export interface RiskInput {
  website: string | null
  /** Marketplace store pages where the candidate was found. */
  marketplaceUrls: readonly string[]
  /** Brands the candidate sells, each with the page that says so. */
  brandsSold: readonly { brand: string; url: string }[]
  /** Brands it shows authorisation for (an OEM locator, an authorisation letter on its site). */
  authorisedBrands: readonly string[]
  /** research.grey_market brands. */
  greyMarketBrands: readonly string[]
  /** Certificates on its site with the company domain or name each was issued to. */
  certificates: readonly { url: string; issuedToDomain: string | null; quote?: string | null }[]
  /** A claim of OEM authorisation on its site, and whether the OEM's locator confirms it. */
  oemClaim: { url: string; quote: string } | null
  oemLocatorConfirmed: boolean
  /** Model-judged signals: accepted only with a URL and a quote. */
  modelSignals: readonly { kind: string; url: string | null; quote: string | null }[]
}

const norm = (s: string) => s.trim().toLowerCase()

export function riskFlags(i: RiskInput): RiskFlag[] {
  const out: RiskFlag[] = []
  const own = i.website ? registrableDomain(i.website) : null

  if (!own && i.marketplaceUrls[0])
    out.push({ kind: 'marketplace_only', evidenceUrl: i.marketplaceUrls[0] })

  const authorised = new Set(i.authorisedBrands.map(norm))
  const grey = new Set(i.greyMarketBrands.map(norm))
  const greyHit = i.brandsSold.find(
    (b) => grey.has(norm(b.brand)) && !authorised.has(norm(b.brand))
  )
  if (greyHit) out.push({ kind: 'grey_market', evidenceUrl: greyHit.url, quote: greyHit.brand })

  if (own) {
    const cert = i.certificates.find((c) => {
      const to = c.issuedToDomain ? registrableDomain(c.issuedToDomain) : null
      return to !== null && to !== own
    })
    if (cert)
      out.push({ kind: 'certificate_mismatch', evidenceUrl: cert.url, quote: cert.quote ?? null })
  }

  if (i.oemClaim && !i.oemLocatorConfirmed)
    out.push({ kind: 'oem_claim_unverified', evidenceUrl: i.oemClaim.url, quote: i.oemClaim.quote })

  for (const s of i.modelSignals) {
    if (!(RISK_FLAG_KINDS as readonly string[]).includes(s.kind)) continue
    if (!s.url || !s.quote?.trim()) continue
    const kind = s.kind as RiskFlagKind
    if (out.some((f) => f.kind === kind)) continue
    out.push({ kind, evidenceUrl: s.url, quote: s.quote })
  }

  return out.filter((f) => isHttpUrl(f.evidenceUrl))
}

function isHttpUrl(u: string): boolean {
  try {
    const p = new URL(u).protocol
    return p === 'https:' || p === 'http:'
  } catch {
    return false
  }
}
