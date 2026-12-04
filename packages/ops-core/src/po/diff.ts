// The PO check's differences (S22-T04, board 69): the client's PO against our quotation, line by line and term by
// term, each with a suggested resolution. Pure.

export type PoQuoteLine = {
  lineNo: number
  description: string
  clientPartNo: string | null
  qty: number
  rate: number | null
}
export type PoLineIn = {
  position: number
  description: string
  clientPartNo: string | null
  qty: number
  rate: number | null
}

export type PoLineCheck = 'match' | 'quantity' | 'rate' | 'added' | 'not_ordered'
export type PoResolution = 'accept' | 'ask_client' | 'owner_decision' | 'ours_applies' | 'match'

export type PoLineDiff = {
  key: string
  lineNo: number | null
  description: string
  quotedQty: number | null
  poQty: number | null
  quotedRate: number | null
  poRate: number | null
  check: PoLineCheck
  suggestion: PoResolution
  note: string | null
}

export type PoTermKey =
  'payment' | 'delivery' | 'late_delivery' | 'documents' | 'inspection' | 'warranty'
export type PoTermDiff = {
  key: string
  term: PoTermKey
  ours: string | null
  theirs: string | null
  sub: string | null
  match: boolean
  suggestion: PoResolution
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const words = (s: string) =>
  new Set(
    norm(s)
      .split(' ')
      .filter((w) => w.length > 2)
  )
function similar(a: string, b: string): number {
  const A = words(a)
  const B = words(b)
  if (!A.size || !B.size) return 0
  let n = 0
  for (const w of A) if (B.has(w)) n += 1
  return n / Math.max(A.size, B.size)
}

/** Price breaks of the selected supplier quote line: a lower quantity keeps the price when no break is crossed. */
export type PoPriceHold = {
  lineNo: number
  holds: boolean
  minQty: number | null
  supplier: string | null
}

/**
 * Match PO lines to quotation lines (client part no, then position, then description similarity) and say what
 * differs: quantity, rate, a line added on the PO, a quoted line not ordered.
 */
export function computeLineDiffs(
  quote: readonly PoQuoteLine[],
  po: readonly PoLineIn[],
  holds: readonly PoPriceHold[] = []
): PoLineDiff[] {
  const used = new Set<number>()
  const pairs: Array<{ q: PoQuoteLine | null; p: PoLineIn | null }> = []
  for (const p of po) {
    let q =
      (p.clientPartNo &&
        quote.find(
          (x) =>
            !used.has(x.lineNo) && x.clientPartNo && norm(x.clientPartNo) === norm(p.clientPartNo!)
        )) ||
      quote.find(
        (x) =>
          !used.has(x.lineNo) &&
          x.lineNo === p.position &&
          similar(x.description, p.description) >= 0.3
      ) ||
      null
    if (!q) {
      let best: PoQuoteLine | null = null
      let score = 0
      for (const x of quote) {
        if (used.has(x.lineNo)) continue
        const s = similar(x.description, p.description)
        if (s > score) {
          score = s
          best = x
        }
      }
      if (best && score >= 0.5) q = best
    }
    if (q) used.add(q.lineNo)
    pairs.push({ q, p })
  }
  for (const q of quote) if (!used.has(q.lineNo)) pairs.push({ q, p: null })
  return pairs
    .map(({ q, p }): PoLineDiff => {
      if (q && p) {
        const qtyDiff = q.qty !== p.qty
        const rateDiff = p.rate !== null && q.rate !== null && Math.abs(p.rate - q.rate) > 0.005
        const hold = holds.find((h) => h.lineNo === q.lineNo)
        const check: PoLineCheck = rateDiff ? 'rate' : qtyDiff ? 'quantity' : 'match'
        const note =
          check === 'quantity'
            ? p.qty < q.qty && hold?.holds
              ? `${hold.supplier ?? 'The supplier'} quoted ${q.qty}; the price holds at ${p.qty}${hold.minQty ? ` (no break below ${hold.minQty})` : ''}. Accept: supplier PO for ${p.qty}.`
              : `Quoted ${q.qty}, ordered ${p.qty}.`
            : check === 'rate'
              ? `Quoted at ${q.rate}, ordered at ${p.rate}.`
              : null
        return {
          key: `line:${q.lineNo}`,
          lineNo: q.lineNo,
          description: q.description,
          quotedQty: q.qty,
          poQty: p.qty,
          quotedRate: q.rate,
          poRate: p.rate,
          check,
          suggestion:
            check === 'match'
              ? 'match'
              : check === 'quantity' && p.qty < q.qty && hold?.holds
                ? 'accept'
                : 'ask_client',
          note,
        }
      }
      if (p)
        return {
          key: `added:${p.position}`,
          lineNo: null,
          description: p.description,
          quotedQty: null,
          poQty: p.qty,
          quotedRate: null,
          poRate: p.rate,
          check: 'added',
          suggestion: 'ask_client',
          note: 'On the PO but not on our quotation.',
        }
      return {
        key: `line:${q!.lineNo}`,
        lineNo: q!.lineNo,
        description: q!.description,
        quotedQty: q!.qty,
        poQty: null,
        quotedRate: q!.rate,
        poRate: null,
        check: 'not_ordered',
        suggestion: 'accept',
        note: 'Quoted but not ordered.',
      }
    })
    .sort((a, b) => (a.lineNo ?? 9999) - (b.lineNo ?? 9999))
}

export type PoTermsIn = {
  payment: string | null
  incoterm: string | null
  deliveryDate: string | null
  leadWeeks: number | null
  documents: string | null
  inspection: string | null
  warranty: string | null
  latePenalty: { ratePctPerWeek: number | null; capPct: number | null; text: string } | null
}

const days = (s: string | null) => (s ? Number(/(\d{1,3})\s*days?/i.exec(s)?.[1] ?? NaN) : NaN)
const advance = (s: string | null) =>
  s ? Number(/(\d{1,3})\s*%\s*advance/i.exec(s)?.[1] ?? NaN) : NaN

/** Weeks between two YYYY-MM-DD dates, rounded. */
export function weeksBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / (7 * 86_400_000)
  )
}

export function computeTermDiffs(
  ours: PoTermsIn,
  theirs: PoTermsIn,
  poDate: string | null
): PoTermDiff[] {
  const out: PoTermDiff[] = []
  // Payment: the same advance and balance days match; anything else is the person's call (accept is suggested
  // when only the balance days move, the cash effect shows the cost).
  const sameAdvance =
    advance(ours.payment) === advance(theirs.payment) ||
    (Number.isNaN(advance(ours.payment)) && Number.isNaN(advance(theirs.payment)))
  const payMatch =
    !theirs.payment ||
    (!!ours.payment &&
      (norm(ours.payment) === norm(theirs.payment) ||
        (sameAdvance && days(ours.payment) === days(theirs.payment))))
  out.push({
    key: 'term:payment',
    term: 'payment',
    ours: ours.payment,
    theirs: theirs.payment,
    sub: null,
    match: payMatch,
    suggestion: payMatch
      ? 'match'
      : sameAdvance && !Number.isNaN(days(theirs.payment))
        ? 'accept'
        : 'ask_client',
  })
  const ourDelivery =
    [ours.incoterm, ours.leadWeeks ? `${ours.leadWeeks} weeks ARO` : null]
      .filter(Boolean)
      .join(' · ') || null
  const theirDelivery =
    [theirs.incoterm, theirs.deliveryDate ? `on or before ${theirs.deliveryDate}` : null]
      .filter(Boolean)
      .join(' · ') || null
  const weeks = theirs.deliveryDate && poDate ? weeksBetween(poDate, theirs.deliveryDate) : null
  const incoOk =
    !theirs.incoterm ||
    !ours.incoterm ||
    norm(theirs.incoterm).split(' ')[0] === norm(ours.incoterm).split(' ')[0]
  const leadOk = weeks === null || ours.leadWeeks === null || weeks >= ours.leadWeeks
  out.push({
    key: 'term:delivery',
    term: 'delivery',
    ours: ourDelivery,
    theirs: theirDelivery,
    sub: weeks !== null ? `${theirs.deliveryDate} is ${weeks} weeks from the PO` : null,
    match: incoOk && leadOk,
    suggestion: incoOk && leadOk ? 'match' : 'ask_client',
  })
  if (theirs.latePenalty)
    out.push({
      key: 'term:late_delivery',
      term: 'late_delivery',
      ours: ours.latePenalty?.text ?? null,
      theirs: theirs.latePenalty.text,
      sub: null,
      match: !!ours.latePenalty,
      suggestion: ours.latePenalty ? 'match' : 'owner_decision',
    })
  for (const k of ['documents', 'inspection', 'warranty'] as const) {
    if (!theirs[k] && !ours[k]) continue
    const match = !theirs[k] || (!!ours[k] && similar(ours[k]!, theirs[k]!) >= 0.5)
    out.push({
      key: `term:${k}`,
      term: k,
      ours: ours[k],
      theirs: theirs[k] ?? (k === 'warranty' ? 'Not stated' : null),
      sub: null,
      match: k === 'warranty' && !theirs[k] ? false : match,
      suggestion: k === 'warranty' && !theirs[k] ? 'ours_applies' : match ? 'match' : 'ask_client',
    })
  }
  return out
}
