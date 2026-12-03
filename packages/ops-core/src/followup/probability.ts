// Pipeline probability by the client's status (S22; settings pipeline.probability_by_client_status). Pure.
export const CLIENT_STATUSES = [
  'received',
  'technical_review',
  'evaluating',
  'still_deciding',
  'budget_approval',
  'asked_for_changes',
  'asked_for_discount',
  'counter_offer',
  'shortlisted',
  'po_to_follow',
  'po_received',
  'no_reply',
] as const
export type ClientStatusKey = (typeof CLIENT_STATUSES)[number]

export const CLIENT_STATUS_LABEL: Record<ClientStatusKey, string> = {
  received: 'Received',
  technical_review: 'Technical review',
  evaluating: 'Evaluating',
  still_deciding: 'Still deciding',
  budget_approval: 'Budget approval',
  asked_for_changes: 'Asked for changes',
  asked_for_discount: 'Asked for a discount',
  counter_offer: 'Counter-offer',
  shortlisted: 'Shortlisted',
  po_to_follow: 'PO to follow',
  po_received: 'PO received',
  no_reply: 'No reply',
}

/** The probability for a status, from the settings table; a typed value always wins. */
export function probabilityFor(
  status: string | null | undefined,
  table: Readonly<Record<string, number>>,
  typed?: number | null
): number | null {
  if (typed !== null && typed !== undefined) return Math.max(0, Math.min(100, Math.round(typed)))
  if (!status) return null
  const v = table[status]
  return typeof v === 'number' ? v : null
}

/**
 * Board 67 Counter-offer: the margin at the client's target price, (target − landed) / target, with the
 * quotation's landed cost (AED) converted at its locked rate (AED per unit of the quotation currency). Null when
 * either is missing or the target is not positive.
 */
export function counterOfferMarginPct(
  target: number,
  landedAed: number | null,
  fxToAed: number | null
): number | null {
  if (!(target > 0) || landedAed === null || !fxToAed || !(fxToAed > 0)) return null
  const landed = landedAed / fxToAed
  return Math.round(((target - landed) / target) * 1000) / 10
}
