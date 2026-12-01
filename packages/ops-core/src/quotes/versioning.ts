/**
 * Duplicates, revisions and fragments of supplier quotes (S15-T03, board 147 "forwarded twice", "quote over three
 * emails", board 145 v2).
 *
 *   duplicate  the same supplier and (the same supplier ref and the same file hash) or the same content hash:
 *              one quote, two sources.
 *   revision   the same supplier and RFQ, with the same supplier ref dated later, or a reply in the same thread
 *              after Indus asked something, with prices or terms changed: a v2 supersedes the open quote.
 *   fragment   a later message from the same supplier on the same RFQ within 7 days that adds only lead times,
 *              freight or terms (no unit prices): a source on the open quote, its values tagged with it.
 */
export interface QuoteFingerprint {
  supplierId: string
  rfqId: string | null
  supplierRef: string | null
  fileHash: string | null
  contentSha256: string | null
  /** YYYY-MM-DD */
  quoteDate: string | null
  receivedAt: string
  threadId: string | null
  /** Unit prices by line key (part number or position), as parsed decimal strings. */
  prices: Readonly<Record<string, string>>
  terms: Readonly<Record<string, string | null>>
  /** The message holds at least one unit price. */
  hasPrices: boolean
}

export function isDuplicate(n: QuoteFingerprint, e: QuoteFingerprint): boolean {
  if (n.supplierId !== e.supplierId) return false
  if (n.contentSha256 && n.contentSha256 === e.contentSha256) return true
  return (
    !!n.supplierRef && n.supplierRef === e.supplierRef && !!n.fileHash && n.fileHash === e.fileHash
  )
}

function changed(n: QuoteFingerprint, e: QuoteFingerprint): boolean {
  const keys = new Set([...Object.keys(n.prices), ...Object.keys(e.prices)])
  for (const k of keys)
    if (n.prices[k] && e.prices[k] && Number(n.prices[k]) !== Number(e.prices[k])) return true
  for (const k of new Set([...Object.keys(n.terms), ...Object.keys(e.terms)]))
    if (
      (n.terms[k] ?? null) !== (e.terms[k] ?? null) &&
      n.terms[k] !== undefined &&
      n.terms[k] !== null
    )
      return true
  return false
}

export function isRevision(
  n: QuoteFingerprint,
  e: QuoteFingerprint,
  ctx: { askedSinceInThread?: boolean } = {}
): boolean {
  if (n.supplierId !== e.supplierId || !n.rfqId || n.rfqId !== e.rfqId) return false
  if (isDuplicate(n, e) || !n.hasPrices) return false
  const sameRefLater =
    !!n.supplierRef &&
    n.supplierRef === e.supplierRef &&
    (n.quoteDate ?? n.receivedAt.slice(0, 10)) > (e.quoteDate ?? e.receivedAt.slice(0, 10))
  const replyAfterAsk = !!ctx.askedSinceInThread && !!n.threadId && n.threadId === e.threadId
  return (sameRefLater || replyAfterAsk) && changed(n, e)
}

export const FRAGMENT_WINDOW_DAYS = 7
export type FragmentContribution = 'lead_times' | 'freight' | 'terms'

/** What a later message adds to an open quote, or null when it is a quote of its own. */
export function fragmentOf(
  n: QuoteFingerprint & { leadTimes: boolean; freight: boolean },
  e: QuoteFingerprint
): FragmentContribution | null {
  if (n.supplierId !== e.supplierId || !n.rfqId || n.rfqId !== e.rfqId || n.hasPrices) return null
  const days = (Date.parse(n.receivedAt) - Date.parse(e.receivedAt)) / 86_400_000
  if (days < 0 || days > FRAGMENT_WINDOW_DAYS) return null
  if (n.leadTimes) return 'lead_times'
  if (n.freight) return 'freight'
  return Object.values(n.terms).some((v) => v) ? 'terms' : null
}
