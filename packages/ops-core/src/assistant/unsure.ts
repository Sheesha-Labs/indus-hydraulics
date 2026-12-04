import { z } from 'zod'

/**
 * The one Unsure pattern (S36-T02, board 221): an Unsure chip and the question in plain words; what it is unsure
 * about, with the evidence; the two best options as buttons, plus "Something else". Nothing unsure is ever
 * written into a record; a person's choice is. Pure.
 */
export const UNSURE_KINDS = [
  'classification',
  'reply_attribution',
  'line_mapping',
  'part_number',
  'price_ambiguity',
  'client_identity',
  'duplicate_enquiry',
  'po_check',
  'column_mapping',
  'extraction_value',
] as const
export type UnsureKind = (typeof UNSURE_KINDS)[number]

/** The card's eyebrow per kind. */
export const UNSURE_KIND_LABEL: Readonly<Record<UnsureKind, string>> = {
  classification: 'Classification',
  reply_attribution: 'Reply attribution',
  line_mapping: 'Line mapping',
  part_number: 'Part-number reading',
  price_ambiguity: 'Price ambiguity',
  client_identity: 'Client identity',
  duplicate_enquiry: 'Duplicate enquiry',
  po_check: 'PO check',
  column_mapping: 'Column mapping',
  extraction_value: 'Reading a value',
}

/** The second option when only one candidate is good: the safe choice for each kind. */
export const FALLBACK_SECOND_OPTION: Readonly<Record<UnsureKind, string>> = {
  classification: 'Not business',
  reply_attribution: 'Just keep (no RFQ)',
  line_mapping: 'Not quoted',
  part_number: 'Ask the client',
  price_ambiguity: 'The other unit basis',
  client_identity: 'New client',
  duplicate_enquiry: 'Keep separate',
  po_check: 'Ask the client',
  column_mapping: 'Skip this column',
  extraction_value: 'Ask the client',
}

export interface UnsureCandidate {
  key: string
  label: string
  score: number
  /** ISO time of the evidence, for the tie-break (more recent first). */
  at?: string
}

const optionSchema = z.object({
  key: z.string().min(1).max(80),
  label: z.string().min(1).max(40),
  score: z.number(),
})

export const unsureQuestionSchema = z.object({
  kind: z.enum(UNSURE_KINDS),
  question: z.string().min(3).max(120).regex(/\?$/, 'A question ends with "?"'),
  evidence: z
    .array(z.object({ text: z.string().min(1).max(240), spanId: z.uuid().optional() }))
    .min(1)
    .max(3),
  options: z.tuple([optionSchema, optionSchema]),
  somethingElse: z.object({
    mode: z.enum(['search_record', 'free_value', 'pick_list']),
    hint: z.string().max(120),
  }),
})
export type UnsureQuestion = z.infer<typeof unsureQuestionSchema>

/**
 * The two best options: by score, then the more recent evidence, then the key; when only one is good, the kind's
 * safe second option. The two are always distinct.
 */
export function pickTwoBest(
  candidates: readonly UnsureCandidate[],
  kind: UnsureKind
): [UnsureCandidate, UnsureCandidate] {
  const sorted = [...candidates].sort(
    (a, b) =>
      b.score - a.score || (b.at ?? '').localeCompare(a.at ?? '') || a.key.localeCompare(b.key)
  )
  const seen = new Set<string>()
  const distinct = sorted.filter((c) => (seen.has(c.key) ? false : (seen.add(c.key), true)))
  const fallback: UnsureCandidate = {
    key: `fallback:${kind}`,
    label: FALLBACK_SECOND_OPTION[kind],
    score: 0,
  }
  const first = distinct[0] ?? fallback
  const second =
    distinct[1] ??
    (first.key === fallback.key
      ? { ...fallback, key: `${fallback.key}:2`, label: 'Something else' }
      : fallback)
  return [first, second]
}

/** The Unsure kind an action's Unsure proposal is (S36-T02); the generic reading when the key is not listed. */
const KIND_BY_ACTION: Readonly<Record<string, UnsureKind>> = {
  classify_mail: 'classification',
  link_mail: 'reply_attribution',
  resolve_extracted_line: 'part_number',
  extract_lines: 'part_number',
  create_enquiry: 'duplicate_enquiry',
  capture_supplier_quote: 'line_mapping',
}

export function unsureKindFor(actionKey: string): UnsureKind {
  return KIND_BY_ACTION[actionKey] ?? 'extraction_value'
}
