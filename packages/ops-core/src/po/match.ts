// Matching a client PO to the quotation it answers (S22-T03, board 69 states). Pure: the server gathers the facts.
import { allIndusQ } from '../zoho/indus-number'

export type QuotationCandidate = {
  id: string
  enquiryId: string
  /** "INDUS/Q27001" or "INDUS/Q27001-R2". */
  number: string
  status: string
  /** The revision that replaced it, if any. */
  supersededById: string | null
  clientId: string | null
  clientRef: string | null
  enquiryRef: string
}

export type PoMatch =
  | {
      kind: 'matched'
      quotationId: string
      enquiryId: string
      confidence: 'sure' | 'likely'
      reason: string
      flags: Array<'references_superseded'>
      cited: string | null
    }
  | { kind: 'unsure'; reason: string; candidates: string[] }
  | { kind: 'none'; reason: string }

const base = (n: string) => n.replace(/-R\d+$/i, '').toUpperCase()

/** Follow the revision chain to the latest quotation. */
function latest(q: QuotationCandidate, all: readonly QuotationCandidate[]): QuotationCandidate {
  let cur = q
  for (let i = 0; i < 20 && cur.supersededById; i += 1) {
    const next = all.find((x) => x.id === cur.supersededById)
    if (!next) break
    cur = next
  }
  return cur
}

/**
 * Priority: an INDUS/Q number written in the PO (the latest revision when it cites an older one, flagged), then the
 * enquiry the thread is linked to, then the client's reference, then an ENQ ref. Two different quotations → Unsure.
 */
export function matchPoToQuotation(i: {
  text: string
  threadEnquiryId: string | null
  senderClientId: string | null
  candidates: readonly QuotationCandidate[]
}): PoMatch {
  const live = (q: QuotationCandidate) =>
    !['draft', 'awaiting_approval', 'cancelled'].includes(q.status)
  const cited = allIndusQ(i.text)
  if (cited.length) {
    const hits = new Map<string, { q: QuotationCandidate; cited: string }>()
    for (const c of cited) {
      const exact = i.candidates.find((q) => q.number.toUpperCase() === c.canonical.toUpperCase())
      const family =
        exact ?? i.candidates.find((q) => base(q.number) === base(c.canonical) && live(q))
      if (!family) continue
      const top = latest(family, i.candidates)
      hits.set(top.id, { q: top, cited: c.canonical })
    }
    if (hits.size === 1) {
      const [{ q, cited: c }] = [...hits.values()] as [{ q: QuotationCandidate; cited: string }]
      const superseded = base(c) === base(q.number) && c.toUpperCase() !== q.number.toUpperCase()
      return {
        kind: 'matched',
        quotationId: q.id,
        enquiryId: q.enquiryId,
        confidence: 'sure',
        reason: `The PO cites ${c}`,
        flags: superseded ? ['references_superseded'] : [],
        cited: c,
      }
    }
    if (hits.size > 1)
      return {
        kind: 'unsure',
        reason: 'The PO cites more than one of our quotations',
        candidates: [...hits.keys()],
      }
  }
  const pick = (
    list: QuotationCandidate[],
    reason: string,
    confidence: 'sure' | 'likely'
  ): PoMatch | null => {
    const tops = [
      ...new Map(
        list
          .filter(live)
          .map((q) => latest(q, i.candidates))
          .map((q) => [q.id, q])
      ).values(),
    ]
    if (tops.length === 1)
      return {
        kind: 'matched',
        quotationId: tops[0]!.id,
        enquiryId: tops[0]!.enquiryId,
        confidence,
        reason,
        flags: [],
        cited: null,
      }
    if (tops.length > 1)
      return {
        kind: 'unsure',
        reason: `${reason}, but it has more than one quotation`,
        candidates: tops.map((q) => q.id),
      }
    return null
  }
  if (i.threadEnquiryId) {
    const m = pick(
      i.candidates.filter((q) => q.enquiryId === i.threadEnquiryId),
      'It arrived in the quotation’s thread',
      'sure'
    )
    if (m) return m
  }
  const text = i.text.toUpperCase()
  const byRef = i.candidates.filter(
    (q) =>
      q.clientRef &&
      q.clientRef.length >= 4 &&
      text.includes(q.clientRef.toUpperCase()) &&
      (!i.senderClientId || q.clientId === i.senderClientId)
  )
  const m1 = byRef.length ? pick(byRef, 'It quotes the client’s own reference', 'likely') : null
  if (m1) return m1
  const byEnq = i.candidates.filter((q) => text.includes(q.enquiryRef.toUpperCase()))
  const m2 = byEnq.length ? pick(byEnq, 'It quotes our enquiry reference', 'likely') : null
  if (m2) return m2
  return {
    kind: 'none',
    reason: 'No quotation of ours is named, and the mail is not in a quotation’s thread',
  }
}
