/**
 * The bid pack (S32-T05, board 176): the items a tender's pack is made of, derived from its requirements, its
 * deviations, its pricing and its bid bond; whether the pack is complete; and what a download does when it is
 * not (settings `tenders.incomplete_pack_rule`: warn lets the person download after a confirmation listing the
 * gaps, block refuses until complete; §9.3, awaiting sign-off). Pure.
 */
export type BidItemKind =
  | 'priced_schedule'
  | 'compliance_statement'
  | 'deviation_list'
  | 'technical_documents'
  | 'company_documents'
  | 'form'
  | 'other'

export type BidItemStatus = 'ready' | 'missing' | 'in_progress' | 'not_applicable'

export interface BidReq {
  id: string
  category: string
  text: string
  status: BidItemStatus
  evidenceKind: string | null
}

export interface DerivedItem {
  kind: BidItemKind
  label: string
  detail: string
  status: BidItemStatus
  /** For aggregate items: how many requirements behind it are still missing. */
  missingCount: number
  requirementIds: string[]
  position: number
}

export interface DeriveInput {
  requirements: readonly BidReq[]
  deviations: number
  /** The pricing the schedule would use: an Owner-approved (or sent) quotation, only a draft, or none. */
  pricing: { state: 'approved' | 'draft' | 'none'; lines: number }
  scheduleName: string | null
  bidBondRequired: boolean
}

const open = (r: BidReq) => r.status === 'missing' || r.status === 'in_progress'

function aggregate(
  kind: BidItemKind,
  label: string,
  reqs: readonly BidReq[],
  detail: string,
  position: number
): DerivedItem {
  const missing = reqs.filter(open).length
  return {
    kind,
    label,
    detail,
    status: !reqs.length
      ? 'ready'
      : missing === 0
        ? 'ready'
        : missing === reqs.length
          ? 'missing'
          : 'in_progress',
    missingCount: missing,
    requirementIds: reqs.map((r) => r.id),
    position,
  }
}

export function deriveItems(i: DeriveInput): DerivedItem[] {
  const items: DerivedItem[] = []
  let p = 0
  items.push({
    kind: 'priced_schedule',
    label: `Priced schedule${i.scheduleName ? ` · ${i.scheduleName}` : ''}`,
    detail:
      i.pricing.state === 'approved'
        ? `Filled from Pricing · ${i.pricing.lines} line${i.pricing.lines === 1 ? '' : 's'}`
        : i.pricing.state === 'draft'
          ? 'Waiting for approved pricing'
          : 'No quotation priced yet',
    status: i.pricing.state === 'approved' ? 'ready' : 'missing',
    missingCount: i.pricing.state === 'approved' ? 0 : 1,
    requirementIds: i.requirements
      .filter((r) => r.category === 'commercial' && /schedule|price/i.test(r.text))
      .map((r) => r.id),
    position: p++,
  })
  items.push({
    kind: 'compliance_statement',
    label: 'Compliance statement',
    detail: i.deviations ? 'Full compliance except listed deviations' : 'Full compliance',
    status: 'ready',
    missingCount: 0,
    requirementIds: [],
    position: p++,
  })
  if (i.deviations)
    items.push({
      kind: 'deviation_list',
      label: 'Deviation list',
      detail: `${i.deviations} deviation${i.deviations === 1 ? '' : 's'}`,
      status: 'ready',
      missingCount: 0,
      requirementIds: [],
      position: p++,
    })
  const tech = i.requirements.filter((r) => r.evidenceKind === 'supplier_certificates')
  if (tech.length)
    items.push(
      aggregate(
        'technical_documents',
        'Technical documents',
        tech,
        `${tech.length} certificate${tech.length === 1 ? '' : 's'} and datasheets asked`,
        p++
      )
    )
  const company = i.requirements.filter((r) => r.evidenceKind === 'company_document')
  if (company.length)
    items.push(
      aggregate(
        'company_documents',
        'Company documents',
        company,
        company
          .map((r) => r.text)
          .slice(0, 4)
          .join(', '),
        p++
      )
    )
  for (const f of i.requirements.filter((r) => r.category === 'form'))
    items.push({
      kind: 'form',
      label: f.text,
      detail: f.evidenceKind === 'signed_by_owner' ? 'Signed by the Owner' : 'Completed form',
      status: f.status,
      missingCount: open(f) ? 1 : 0,
      requirementIds: [f.id],
      position: p++,
    })
  if (i.bidBondRequired)
    items.push({
      kind: 'other',
      label: 'Bid bond',
      detail: 'Bank guarantee as the tender asks',
      status: 'missing',
      missingCount: 1,
      requirementIds: [],
      position: p++,
    })
  return items
}

export interface PackItemState {
  label: string
  status: BidItemStatus
  missingCount: number
  stale: boolean
  required: boolean
  detail?: string | null
}

export interface Completeness {
  ready: boolean
  missing: Array<{ label: string; reason: string }>
  stale: string[]
}

export function completeness(items: readonly PackItemState[]): Completeness {
  const missing = items
    .filter((it) => it.required && (it.status === 'missing' || it.status === 'in_progress'))
    .map((it) => ({
      label: it.label,
      reason: it.status === 'in_progress' ? `${it.missingCount} missing` : (it.detail ?? 'Missing'),
    }))
  const stale = items.filter((it) => it.stale).map((it) => it.label)
  return { ready: missing.length === 0 && stale.length === 0, missing, stale }
}

export function downloadDecision(
  rule: 'warn' | 'block',
  c: Completeness
): { allowed: boolean; confirmText: string | null; reason: string | null } {
  if (c.ready) return { allowed: true, confirmText: null, reason: null }
  const gaps = [
    ...c.missing.map((m) => `${m.label} (${m.reason})`),
    ...c.stale.map((s) => `${s} (changed since the last build)`),
  ]
  if (rule === 'block')
    return {
      allowed: false,
      confirmText: null,
      reason: `The pack is not complete: ${gaps.join('; ')}.`,
    }
  return {
    allowed: true,
    confirmText: `The pack is not complete: ${gaps.join('; ')}. Download anyway?`,
    reason: null,
  }
}

/**
 * The buyer's schedule columns by header words, for the priced schedule (never guessed: a column is taken only
 * when its header says what it is). Returns null when the item number or unit price column is not found.
 */
export interface BuyerScheduleColumns {
  headerRow: number
  item: number
  unitPrice: number
  total: number | null
  make: number | null
  delivery: number | null
}

export function buyerScheduleColumns(
  rows: ReadonlyArray<ReadonlyArray<string>>
): BuyerScheduleColumns | null {
  for (let r = 0; r < Math.min(rows.length, 20); r += 1) {
    const cells = rows[r]!.map((c) => c.toLowerCase().trim())
    const find = (re: RegExp) => {
      const i = cells.findIndex((c) => re.test(c))
      return i >= 0 ? i : null
    }
    const item = find(/^(item|line|sl\.?|s\.? ?no\.?|no\.?)\b/)
    const unitPrice = find(/unit\s*(price|rate)|^rate\b|price\s*per/)
    if (item === null || unitPrice === null) continue
    return {
      headerRow: r,
      item,
      unitPrice,
      total: find(/^(total|amount|extended|line total)/),
      make: find(/\b(make|brand|manufacturer)\b/),
      delivery: find(/\b(delivery|lead)\b/),
    }
  }
  return null
}
