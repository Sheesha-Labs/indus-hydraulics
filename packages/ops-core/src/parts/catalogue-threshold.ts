import { isAskedOften, type CatalogueSuggestSettings } from './stats'

/**
 * Board 166 · catalogue suggestions (S29-T05). Pure. A part asked often enough (settings parts.catalogue_suggest) and
 * not on the website is suggested to the website team; a status the hand-off has moved on (sent, drafted, published)
 * or a person's "declined" is never moved back by the scan.
 */
export type SuggestionStatus =
  'not_suggested' | 'suggested' | 'drafted' | 'sent' | 'published' | 'declined'

export function meetsThreshold(
  stat: { asked6m: number; clients6m: number },
  s: CatalogueSuggestSettings
): boolean {
  return isAskedOften(stat, s)
}

export function suggestionStatusFor(
  stat: { asked6m: number; clients6m: number; onWebsite: boolean },
  existing: SuggestionStatus | null,
  s: CatalogueSuggestSettings
): SuggestionStatus {
  if (existing && ['sent', 'drafted', 'published', 'declined'].includes(existing)) return existing
  if (stat.onWebsite) return 'not_suggested'
  return meetsThreshold(stat, s) ? 'suggested' : 'not_suggested'
}

/** A payload string field names a supplier when any supplier term appears in it as a whole word, case ignored. */
export function supplierTermsIn(text: string, terms: readonly string[]): string[] {
  const lower = text.toLowerCase()
  return terms.filter((t) => {
    const term = t.trim().toLowerCase()
    if (term.length < 3) return false
    const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`).test(lower)
  })
}
