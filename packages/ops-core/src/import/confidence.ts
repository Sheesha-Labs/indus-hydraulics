/**
 * Import confidence (S20-T02a, ADR-12): Sure / Likely / Unsure computed by code from the evidence a candidate
 * carries, never the model's own say. Bulk accept takes Sure rows only; Likely and Unsure ask.
 *
 *   points  Zoho id present 2 · a person recorded it (an old-admin account or quotation) 2 · three sources agree 2
 *           (two agree 1) · domain match 1 · signature evidence 1 · PO or invoice seen 1
 *   Sure ≥ 3 · Likely ≥ 1 · Unsure otherwise
 *   caps    conflicting evidence → Unsure; a personal mail domain (gmail.com …) is never Sure for a company;
 *           a value read with a flag (decimal, look-alike, set vs piece) is never Sure
 */
export type ImportConfidence = 'sure' | 'likely' | 'unsure'

export interface ConfidenceChecks {
  zohoId?: boolean
  /** A person entered it in the old admin (an account, a quotation): not a guess from mail. */
  personRecorded?: boolean
  /** How many sources (mail, old admin, Zoho, files) saw the same record. */
  sourcesAgree?: number
  domainMatch?: boolean
  signatureEvidence?: boolean
  poOrInvoiceSeen?: boolean
  personalDomain?: boolean
  conflicting?: boolean
  flagged?: boolean
}

export function importConfidence(c: ConfidenceChecks): ImportConfidence {
  if (c.conflicting) return 'unsure'
  let points = 0
  if (c.zohoId) points += 2
  if (c.personRecorded) points += 2
  if ((c.sourcesAgree ?? 1) >= 3) points += 2
  else if ((c.sourcesAgree ?? 1) === 2) points += 1
  if (c.domainMatch) points += 1
  if (c.signatureEvidence) points += 1
  if (c.poOrInvoiceSeen) points += 1
  let level: ImportConfidence = points >= 3 ? 'sure' : points >= 1 ? 'likely' : 'unsure'
  if ((c.personalDomain || c.flagged) && level === 'sure') level = 'likely'
  return level
}
