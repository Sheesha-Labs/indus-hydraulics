/**
 * Every form a person types for a record (S31-T01, board 208): what `ops.refresh_search_document` stores in
 * `search_document.refs`, upper case, in the same order, without blanks or repeats. The SQL function mirrors this
 * file exactly; `refs-parity.db.test.ts` compares the two for every kind.
 */
export type IndexedKind =
  | 'enquiry'
  | 'quotation'
  | 'supplier_rfq'
  | 'supplier_quote'
  | 'order'
  | 'supplier_po'
  | 'claim'
  | 'company'
  | 'contact'
  | 'part'
  | 'tender'
  | 'document'

type Str = string | null | undefined

/** Letters and digits only, upper case (ops.search_norm); null when nothing is left. */
export function searchNorm(s: Str): string | null {
  const n = (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return n || null
}

const up = (s: Str): string | null => (s == null ? null : s.toUpperCase())

/** Drop null and empty, keep the first of each spelling in place. */
function clean(xs: ReadonlyArray<string | null>): string[] {
  const out: string[] = []
  for (const x of xs) if (x && !out.includes(x)) out.push(x)
  return out
}

export type RefsInput =
  | { kind: 'enquiry'; ref: string; clientRef: Str }
  | { kind: 'quotation'; number: Str; baseNumber: number | null; revision: number; clientRef: Str }
  | { kind: 'supplier_rfq'; ref: string }
  | { kind: 'supplier_quote'; supplierRef: Str }
  | { kind: 'order'; ref: string; clientPoNumber: Str }
  | { kind: 'supplier_po'; number: Str }
  | { kind: 'claim'; number: Str }
  | {
      kind: 'company'
      domains: readonly string[]
      primaryDomain: Str
      name: string
      aliases: readonly string[]
    }
  | { kind: 'contact'; email: Str }
  | { kind: 'part'; partNo: string; partNoNorm: string; aliasTexts: readonly string[] }
  | { kind: 'tender'; tenderRef: string; awardPoRef: Str }
  | { kind: 'document'; number: Str }

export function refsFor(r: RefsInput): string[] {
  switch (r.kind) {
    case 'enquiry': {
      const ref = r.ref.toUpperCase()
      return clean([
        ref,
        /^ENQ-(.+)$/.exec(ref)?.[1] ?? null,
        up(r.clientRef),
        searchNorm(r.clientRef),
      ])
    }
    case 'quotation': {
      const b = r.baseNumber
      const base = b == null ? [] : [`INDUS/Q${b}`, `Q${b}`, String(b)]
      const rev =
        b != null && r.revision > 1
          ? [`INDUS/Q${b}-R${r.revision}`, `Q${b}-R${r.revision}`, `${b}-R${r.revision}`]
          : []
      return clean([up(r.number), ...base, ...rev, up(r.clientRef), searchNorm(r.clientRef)])
    }
    case 'supplier_rfq': {
      const ref = r.ref.toUpperCase()
      return clean([ref, ref.replace(/^IH-/, ''), ref.replace(/^IH-RFQ-/, '')])
    }
    case 'supplier_quote':
      return clean([up(r.supplierRef), searchNorm(r.supplierRef)])
    case 'order':
      return clean([r.ref.toUpperCase(), up(r.clientPoNumber), searchNorm(r.clientPoNumber)])
    case 'supplier_po': {
      const n = up(r.number)
      return clean([n, n?.replace(/^INDUS\//, '') ?? null, n?.replace(/^INDUS\/PO/, '') ?? null])
    }
    case 'claim':
      return clean([up(r.number)])
    case 'company':
      return clean([
        ...[...r.domains, r.primaryDomain ?? null].map((d) => up(d)),
        r.name.toUpperCase(),
        ...r.aliases.map((a) => a.toUpperCase()),
      ])
    case 'contact':
      return clean([up(r.email)])
    case 'part':
      return clean([
        r.partNo.toUpperCase(),
        r.partNoNorm,
        ...[...r.aliasTexts].sort().map((a) => a.toUpperCase()),
      ])
    case 'tender':
      return clean([r.tenderRef.toUpperCase(), searchNorm(r.tenderRef), up(r.awardPoRef)])
    case 'document': {
      const n = up(r.number)
      return clean([
        n,
        n?.replace(/^INDUS\//, '') ?? null,
        n?.replace(/^INDUS\/[A-Z]{2,3}/, '') ?? null,
      ])
    }
  }
}

/** The forms to look up for a typed string: upper case, its compact key, and the parser's variants. */
export function lookupForms(typed: string, variants: readonly string[] = []): string[] {
  const t = typed.trim().toUpperCase()
  return clean([t, ...variants.map((v) => v.toUpperCase()), searchNorm(t)])
}
