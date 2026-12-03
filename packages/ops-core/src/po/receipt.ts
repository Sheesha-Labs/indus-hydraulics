// #25 Acknowledge PO receipt (S22-T03): the receipt says we have the PO and will confirm it, nothing else. Pure.

export type ReceiptFinding = { what: string; text: string }

const RULES: ReadonlyArray<[string, RegExp]> = [
  [
    'an amount',
    /\b(?:AED|USD|EUR|GBP|SAR|QAR|OMR|KWD|BHD|INR|CNY)\s?\d|\$\s?\d|\d[\d,]*\.\d{2}\b/i,
  ],
  ['an Incoterm', /\b(?:EXW|FCA|FAS|FOB|CFR|CIF|CPT|CIP|DAP|DPU|DDP)\b/],
  [
    'payment terms',
    /\b(?:advance|balance|net\s*\d+|days?\s+from\s+invoice|payment\s+terms?|letter\s+of\s+credit|\bL\/C\b)\b/i,
  ],
  [
    'a delivery promise',
    /\b(?:deliver(?:y|ed)?\s+(?:by|on|within|in)|ship(?:ped|ment)?\s+(?:by|on|within)|lead\s*time|ready\s+by|ex[-\s]?stock)\b/i,
  ],
]

/** What the receipt must not carry: amounts, Incoterms, payment terms, delivery promises. Empty = clean. */
export function receiptFindings(text: string): ReceiptFinding[] {
  const out: ReceiptFinding[] = []
  for (const [what, re] of RULES) {
    const m = re.exec(text)
    if (m) out.push({ what, text: m[0] })
  }
  return out
}
