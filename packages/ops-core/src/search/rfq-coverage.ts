/**
 * The "why didn't a supplier get the RFQ" answer (S35-T04, board 227): the executor gathers facts from the
 * records; this writes the sentence. The model only chose the query; every name, count and reason here comes
 * from the facts. Pure.
 */
export interface RfqCoverageGroup {
  name: string
  trade: string | null
  rfqRefs: string[]
  suppliers: string[]
}

export interface RfqCoverageFacts {
  enquiryRef: string
  found: boolean
  groups: RfqCoverageGroup[]
  supplier?: {
    name: string
    found: boolean
    blocked: boolean
    /** This enquiry's RFQs the supplier received (not withdrawn). */
    gotRfqs: Array<{ ref: string; group: string }>
    /** RFQs ever sent to the supplier, and how many of them in the line's trade it quoted. */
    rfqsEver: number
    quotedInTrade: number | null
  }
  line?: {
    no: number
    found: boolean
    description: string
    group: string | null
    trade: string | null
    /** The supplier's RFQ carried this line. */
    sentToSupplier: boolean
    /** Who did get the line. */
    wentTo: string[]
  }
}

const list = (xs: readonly string[]): string =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`
const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

export function rfqCoverageAnswer(f: RfqCoverageFacts): string {
  if (!f.found) return `No enquiry ${f.enquiryRef} is on record.`
  const s = f.supplier
  const l = f.line
  if (l && !l.found) return `${f.enquiryRef} has no line ${l.no}.`
  if (!s) {
    if (!f.groups.length)
      return `${f.enquiryRef} has no trade groups yet, so no RFQs have gone out.`
    const parts = f.groups.map((g) =>
      g.rfqRefs.length
        ? `${g.name}: ${list(g.rfqRefs)} to ${g.suppliers.length ? list(g.suppliers) : 'no one yet'}`
        : `${g.name}: no RFQ yet`
    )
    return `${f.enquiryRef} has ${f.groups.length} trade group${f.groups.length === 1 ? '' : 's'}. ${parts.join('; ')}.`
  }
  if (!s.found) return `No supplier named ${s.name} is on record.`
  if (s.blocked) return `${s.name} is blocked, so it gets no RFQs.`
  const tradeWord = l?.trade ?? l?.group ?? null
  const neverQuoted =
    tradeWord && s.quotedInTrade === 0 && s.rfqsEver > 0
      ? `${s.name} has never quoted ${tradeWord.toLowerCase()} in ${s.rfqsEver} RFQ${s.rfqsEver === 1 ? '' : 's'}`
      : null
  if (l) {
    if (l.sentToSupplier) {
      const rfq = s.gotRfqs.find((r) => r.group === l.group) ?? s.gotRfqs[0]
      return `${s.name} got line ${l.no}${rfq ? ` in ${rfq.ref}` : ''}.`
    }
    const head = s.gotRfqs.length
      ? `${s.name} did get the ${s.gotRfqs[0]!.group.toLowerCase()} RFQ, ${s.gotRfqs[0]!.ref}, but not line ${l.no}.`
      : `${s.name} did not get an RFQ for ${f.enquiryRef}.`
    const what = `Line ${l.no} is ${short(l.description)}${l.group ? ` (${l.group})` : ''}`
    const why = neverQuoted
      ? `, and ${neverQuoted}`
      : l.group
        ? `, and ${s.name} was not chosen for that group`
        : ', and it is not in a trade group yet'
    const went = l.wentTo.length ? `, so it went to ${list(l.wentTo)} only` : ''
    return `${head} ${what}${why}${went}.`
  }
  if (s.gotRfqs.length)
    return `${s.name} got ${list(s.gotRfqs.map((r) => `${r.ref} (${r.group.toLowerCase()})`))} for ${f.enquiryRef}.`
  const chosen = f.groups
    .filter((g) => g.suppliers.length)
    .map((g) => `${g.name} to ${list(g.suppliers)}`)
  return `${s.name} did not get an RFQ for ${f.enquiryRef}.${chosen.length ? ` The RFQs went: ${chosen.join('; ')}.` : ''}`
}
