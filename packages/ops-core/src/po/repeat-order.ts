// A repeat order: "as per PO 4410", "repeat of PO 4410", "same as our order 4410" (S22-T03). Pure.

const PATTERNS = [
  /\b(?:as\s+per|repeat\s+of|same\s+as|identical\s+to|re-?order\s+of)\s+(?:our\s+|your\s+)?(?:previous\s+|last\s+|earlier\s+)?(?:p\.?o\.?|purchase\s+order|order)\s*(?:no\.?|number|#)?\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-]{2,30})/i,
  /\brepeat\s+order\b[^.\n]{0,40}?(?:p\.?o\.?|order)\s*(?:no\.?|#)?\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-]{2,30})/i,
]

/** The earlier PO number a repeat order points at, or null. */
export function detectRepeatOrder(text: string): string | null {
  for (const re of PATTERNS) {
    const m = re.exec(text)
    if (m?.[1]) return m[1].replace(/[.,;]+$/, '')
  }
  return null
}
