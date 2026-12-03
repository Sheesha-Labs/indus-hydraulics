// The fixed rule: a client is never chased about the quotation's validity (assistant-actions rows 21–22). Checked
// when #22 is drafted, at approval and in the send gate. Pure.

export type ValidityFinding = { phrase: string; index: number }

const PATTERNS: ReadonlyArray<[string, RegExp]> = [
  ['valid until', /\bvalid\s+(?:until|till|through|up\s*to)\b/i],
  ['validity', /\bvalidity\b/i],
  ['expires', /\bexpir(?:es|ed|ing|y|ation)\b/i],
  ['lapse', /\blaps(?:e|es|ed|ing)\b/i],
  ['no longer valid', /\b(?:no\s+longer|not)\s+(?:be\s+)?valid\b/i],
  [
    'before the offer ends',
    /\bbefore\s+(?:the|our)\s+(?:offer|quotation|quote|price)s?\s+(?:ends?|closes?|runs?\s+out)\b/i,
  ],
  [
    'price may change',
    /\bprices?\s+(?:may|might|will|could)\s+(?:change|increase|go\s+up|rise)\b/i,
  ],
  ['limited time', /\blimited[-\s]time\b/i],
  ['hold the price', /\bhold\s+(?:the|our|these)\s+prices?\b/i],
  ['deadline', /\b(?:deadline|act\s+now|hurry|last\s+chance)\b/i],
]

/**
 * Findings in our own words. Lines quoting the client ("> …", or below an "On … wrote:" line) are skipped: a client
 * may ask about validity, and the draft may quote that.
 */
export function findValidityChase(text: string): ValidityFinding[] {
  let offset = 0
  const kept: Array<{ start: number; line: string }> = []
  for (const line of text.split('\n')) {
    if (/^\s*On .+ wrote:\s*$/.test(line)) break
    if (!/^\s*>/.test(line)) kept.push({ start: offset, line })
    offset += line.length + 1
  }
  const out: ValidityFinding[] = []
  for (const k of kept)
    for (const [phrase, re] of PATTERNS) {
      const m = re.exec(k.line)
      if (m) out.push({ phrase, index: k.start + m.index })
    }
  return out.sort((a, b) => a.index - b.index)
}

export const NO_VALIDITY_CHASE =
  'A follow-up never mentions the quotation’s validity or expiry, or presses the client with a deadline.'
