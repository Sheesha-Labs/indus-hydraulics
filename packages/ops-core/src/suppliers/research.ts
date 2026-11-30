import type { ScoringSupplierType as SupplierType } from './scoring'

/**
 * Supplier research vocabulary (S13, P08, boards 123–127): regions in the order a run works through them, the
 * evidence a candidate must carry, contacts with how they were verified, and the risk flags. Pure.
 */
export const RESEARCH_REGIONS = ['uae', 'gcc', 'india', 'oem_authorised', 'china'] as const
export type ResearchRegion = (typeof RESEARCH_REGIONS)[number]

export const REGION_LABEL: Readonly<Record<ResearchRegion, string>> = {
  uae: 'UAE',
  gcc: 'GCC',
  india: 'India',
  oem_authorised: 'OEM / authorised',
  china: 'China',
}

export function isResearchRegion(v: unknown): v is ResearchRegion {
  return typeof v === 'string' && (RESEARCH_REGIONS as readonly string[]).includes(v)
}

/** A verbatim quote from a page, and the page. A candidate without one is never shown. */
export interface Evidence {
  url: string
  quote: string
}

/**
 * How a contact was verified. `on_page`: the value appears verbatim in HTML that Ops itself fetched from the
 * supplier's own domain. `directory_only`: named by the model or seen off the supplier's domain; shown, never sent to.
 */
export type ContactVerification = 'on_page' | 'directory_only'

export interface FoundContact {
  kind: 'email' | 'phone' | 'person'
  value: string
  verification: ContactVerification
  sourceUrl: string | null
  fetchedAt: string | null
  /** "Contact page", "Export page", "Footer" (board 124), or a person's role. */
  label?: string | null
}

export const RISK_FLAG_KINDS = [
  'marketplace_only',
  'grey_market',
  'certificate_mismatch',
  'oem_claim_unverified',
  'copied_spec',
] as const
export type RiskFlagKind = (typeof RISK_FLAG_KINDS)[number]

/** High flags make a candidate C; a low flag allows B (research.priority_rules). */
export const RISK_FLAG_SEVERITY: Readonly<Record<RiskFlagKind, 'high' | 'low'>> = {
  marketplace_only: 'high',
  grey_market: 'high',
  certificate_mismatch: 'high',
  oem_claim_unverified: 'low',
  copied_spec: 'high',
}

export interface RiskFlag {
  kind: RiskFlagKind
  /** Required: a flag without the page that shows it is dropped. */
  evidenceUrl: string
  quote?: string | null
}

export type CandidatePriority = 'a' | 'b' | 'c'

/** Board 124's type labels; "Manufacturer (unbranded)" when a maker sells under no brand of its own. */
export function supplierTypeLabel(type: SupplierType | null, unbranded = false): string {
  switch (type) {
    case 'manufacturer':
      return unbranded ? 'Manufacturer (unbranded)' : 'Manufacturer'
    case 'principal':
      return 'Principal'
    case 'oem':
      return 'OEM'
    case 'distributor':
      return 'Authorised distributor'
    case 'stockist':
      return 'Stockist'
    case 'trader':
      return 'Trader'
    case 'local_shop':
      return 'Local shop'
    case 'forwarder':
      return 'Forwarder'
    case 'marketplace':
      return 'Marketplace store'
    default:
      return 'Type unknown'
  }
}
