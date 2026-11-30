import {
  RISK_FLAG_SEVERITY,
  type CandidatePriority,
  type FoundContact,
  type RiskFlag,
} from './research'
import type { ScoringSupplierType } from './scoring'

/**
 * A/B/C priority of a research candidate (S13-T01, board 124). The wording shown to the Owner is the
 * research.priority_rules setting; these are the thresholds that wording describes:
 *
 *   A  the exact part or its listed range on the supplier's own site, a verified contact, and it makes the part,
 *      is authorised for it, or holds it in local stock; no risk flag.
 *   C  any high-risk flag, a marketplace store only, or no verified contact.
 *   B  everything else: a plausible range with a verified contact and no exact evidence, or one low-risk flag.
 */
export interface PriorityInput {
  type: ScoringSupplierType | null
  /** The exact part number, or a listed range that contains it, on the supplier's own site. */
  exactPart: boolean
  authorised: boolean
  localStock: boolean
  /** False when the only presence is a marketplace store. */
  ownWebsite: boolean
  contacts: readonly FoundContact[]
  flags: readonly RiskFlag[]
}

export interface PriorityResult {
  priority: CandidatePriority
  reasons: string[]
}

const MAKERS: ReadonlySet<ScoringSupplierType> = new Set(['manufacturer', 'principal', 'oem'])

export function hasVerifiedContact(contacts: readonly FoundContact[]): boolean {
  return contacts.some(
    (c) => c.verification === 'on_page' && (c.kind === 'email' || c.kind === 'phone')
  )
}

export function priorityFor(c: PriorityInput): PriorityResult {
  const verified = hasVerifiedContact(c.contacts)
  const high = c.flags.filter((f) => RISK_FLAG_SEVERITY[f.kind] === 'high')
  const low = c.flags.filter((f) => RISK_FLAG_SEVERITY[f.kind] === 'low')
  const marketplace = !c.ownWebsite || c.type === 'marketplace'

  const cReasons: string[] = []
  if (high.length) cReasons.push(`${high.length} high-risk flag${high.length === 1 ? '' : 's'}`)
  if (marketplace) cReasons.push('marketplace store only')
  if (!verified) cReasons.push('no verified contact')
  if (cReasons.length) return { priority: 'c', reasons: cReasons }

  const strongChannel = (c.type !== null && MAKERS.has(c.type)) || c.authorised || c.localStock
  if (c.exactPart && strongChannel && low.length === 0) {
    const why = [
      'exact part on its own site',
      c.localStock ? 'local stock' : c.authorised ? 'authorised channel' : 'makes it',
      'verified contact',
    ]
    return { priority: 'a', reasons: why }
  }

  const bReasons: string[] = []
  if (!c.exactPart) bReasons.push('no proof of the exact part')
  if (c.exactPart && !strongChannel) bReasons.push('not the maker, authorised or holding stock')
  if (low.length) bReasons.push(`${low.length} low-risk flag${low.length === 1 ? '' : 's'}`)
  return { priority: 'b', reasons: bReasons }
}

const RANK: Readonly<Record<CandidatePriority, number>> = { a: 0, b: 1, c: 2 }

/** Best first: priority, then evidence strength (more quotes), then name. */
export function compareCandidates(
  x: { priority: CandidatePriority | null; evidenceCount: number; name: string },
  y: { priority: CandidatePriority | null; evidenceCount: number; name: string }
): number {
  return (
    RANK[x.priority ?? 'c'] - RANK[y.priority ?? 'c'] ||
    y.evidenceCount - x.evidenceCount ||
    x.name.localeCompare(y.name)
  )
}
