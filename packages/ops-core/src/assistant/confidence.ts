/**
 * Confidence from code checks (S36-T02, ADR-08). The model's own confidence is one check at most, never the
 * answer. Sure: every check passes and there is one candidate. Unsure: a span did not resolve, parsers disagree,
 * the value is out of range, or several candidates tie. Likely otherwise. Pure.
 */
export type ConfidenceWord = 'Sure' | 'Likely' | 'Unsure'

export interface UnsureChecks {
  /** Where the value was read: exactly, fuzzily, or not found. */
  span: 'exact' | 'fuzzy' | 'none'
  /** Two independent parsers (or reads) agree. */
  parsersAgree: boolean
  /** The value is inside its plausible range. */
  inRange: boolean
  /** How many candidates scored within the tie margin of the best. */
  candidates: number
  /** The model's self-report, when there is one. */
  modelSays?: 'sure' | 'likely' | 'unsure'
}

export function computeConfidence(c: UnsureChecks): ConfidenceWord {
  if (c.span === 'none' || !c.parsersAgree || !c.inRange || c.candidates !== 1) return 'Unsure'
  if (c.span === 'fuzzy' || c.modelSays === 'unsure' || c.modelSays === 'likely') return 'Likely'
  return 'Sure'
}
