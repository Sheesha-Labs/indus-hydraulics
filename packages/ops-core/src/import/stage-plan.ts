/**
 * The history import's stages (S20-T02a, board 117). One list, in order, with the labels the progress board
 * shows. A stage whose sources are all off is left out. Weights drive the overall percent: reading mail is most of
 * the work, Zoho and the review step little.
 */
export const IMPORT_SOURCES = [
  'gmail_sales',
  'gmail_purchase',
  'zoho_books',
  'legacy_admin',
  'uploaded_files',
] as const
export type ImportSourceKey = (typeof IMPORT_SOURCES)[number]

/**
 * How far back a history import (and the past-mail backfill it starts) reads. 3 months was added for the first
 * real seed (2026-12-05): enough to load the open work and recent clients without a year of mail.
 */
export const HISTORY_MONTHS = [3, 12, 24] as const
export type HistoryMonths = (typeof HISTORY_MONTHS)[number]

/** A stored or posted range as one of the supported ones; anything else reads 12, the old default. */
export function toHistoryMonths(n: unknown): HistoryMonths {
  const v = Number(n)
  return (HISTORY_MONTHS as readonly number[]).includes(v) ? (v as HistoryMonths) : 12
}

export const STAGE_KEYS = [
  'reading_mail',
  'finding_companies',
  'finding_enquiries',
  'reading_attachments',
  'matching_zoho',
  'ready_to_review',
] as const
export type StageKey = (typeof STAGE_KEYS)[number]

export const STAGE_LABELS: Record<StageKey, string> = {
  reading_mail: 'Reading mail',
  finding_companies: 'Finding companies',
  finding_enquiries: 'Finding enquiries',
  reading_attachments: 'Reading attachments',
  matching_zoho: 'Matching Zoho',
  ready_to_review: 'Ready to review',
}

export const STAGE_WEIGHTS: Record<StageKey, number> = {
  reading_mail: 35,
  finding_companies: 15,
  finding_enquiries: 20,
  reading_attachments: 20,
  matching_zoho: 5,
  ready_to_review: 5,
}

export type ImportKind = 'full' | 'incremental' | 'legacy_delta'

export interface PlannedStage {
  key: StageKey
  label: string
  position: number
  weight: number
}

/** Which sources feed each stage. "Finding enquiries" also reads the old admin; "Reading attachments" also
 *  reads dropped folders and the old admin's quotation PDFs. */
const FEEDS: Record<StageKey, readonly ImportSourceKey[]> = {
  reading_mail: ['gmail_sales', 'gmail_purchase'],
  finding_companies: ['gmail_sales', 'gmail_purchase', 'legacy_admin'],
  finding_enquiries: ['gmail_sales', 'gmail_purchase', 'legacy_admin'],
  reading_attachments: ['gmail_sales', 'gmail_purchase', 'legacy_admin', 'uploaded_files'],
  matching_zoho: ['zoho_books'],
  ready_to_review: [],
}

export function stagePlan(
  sources: readonly ImportSourceKey[],
  kind: ImportKind = 'full'
): PlannedStage[] {
  const on = new Set(sources)
  if (on.size === 0) return []
  // A legacy delta (the cutover's last read of the old admin) never reads mail or Zoho.
  if (kind === 'legacy_delta') {
    on.delete('gmail_sales')
    on.delete('gmail_purchase')
    on.delete('zoho_books')
    on.delete('uploaded_files')
  }
  const keys = STAGE_KEYS.filter((k) => k === 'ready_to_review' || FEEDS[k].some((s) => on.has(s)))
  if (keys.length === 1) return []
  return keys.map((key, position) => ({
    key,
    label: STAGE_LABELS[key],
    position,
    weight: STAGE_WEIGHTS[key],
  }))
}

/** The sources a stage reads in this job. */
export function stageSources(
  key: StageKey,
  sources: readonly ImportSourceKey[]
): ImportSourceKey[] {
  return FEEDS[key].filter((s) => sources.includes(s))
}
