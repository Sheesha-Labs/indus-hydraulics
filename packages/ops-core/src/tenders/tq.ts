/**
 * Technical queries (S32-T03, board 174): the TQ deadline's state, the buyer's fixed frame every TQ is written in,
 * and the ref format the numbering service issues (TQ-{nn}). Pure.
 */
export type TqDeadlineState = 'open' | 'due_soon' | 'passed' | 'none'

export function tqDeadlineState(tqDeadline: Date | null, now: Date): TqDeadlineState {
  if (!tqDeadline) return 'none'
  const left = tqDeadline.getTime() - now.getTime()
  if (left <= 0) return 'passed'
  return left <= 24 * 3_600_000 ? 'due_soon' : 'open'
}

/** "Ref TND/TEST/001, item 10: <question>" — the frame the model writes into and a manual TQ starts from. */
export function buyerFormatSkeleton(i: {
  tenderRef: string
  itemNo: number | null
  question: string
}): string {
  const q = i.question.trim().replace(/\s+/g, ' ')
  return `Ref ${i.tenderRef}${i.itemNo ? `, item ${i.itemNo}` : ''}: ${q}`
}

/** TQ-01 … TQ-99, TQ-100 (two digits at least). The numbering service allocates; this formats and checks. */
export function tqRef(n: number): string {
  return `TQ-${String(n).padStart(2, '0')}`
}

export const TQ_REF = /^TQ-[0-9]{2,}$/

export type TqOrigin = 'ours' | 'supplier' | 'buyer'

export function tqOriginLabel(origin: TqOrigin, supplierName: string | null): string {
  if (origin === 'ours') return 'Ours'
  if (origin === 'buyer') return 'From the buyer'
  return supplierName ? `From ${supplierName}` : 'From a supplier'
}

/** What an answer did, as board 174 shows it under the answer. */
export function effectNote(e: {
  specChanged?: boolean
  relayedTo?: number
  equivalentsAllowed?: boolean
  quantityChange?: boolean
}): string | null {
  const parts: string[] = []
  if (e.specChanged)
    parts.push(
      e.relayedTo
        ? `Spec updated; relayed to ${e.relayedTo} supplier${e.relayedTo === 1 ? '' : 's'}`
        : 'Spec updated'
    )
  if (e.equivalentsAllowed) parts.push('Equivalents allowed')
  if (e.quantityChange) parts.push('Quantity change: recorded as an addendum')
  return parts.length ? parts.join(' · ') : null
}
