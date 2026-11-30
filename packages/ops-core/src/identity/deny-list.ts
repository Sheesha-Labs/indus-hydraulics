import { z } from 'zod'
import { digitsOnly, matchTokens, normaliseIdentity } from './normalise'
import type { IdentifierKind, IdentityTerm } from './types'

/**
 * Deny lists from plain facts (S12-T01a, ADR-13). The server reads the facts (src/server/identity/facts.ts); this
 * module only turns them into terms. Two directions:
 *
 *   buildClientDenyList        everything that names the client: what must never reach a supplier.
 *   buildSupplierFactsDenyList everything that names a supplier or its terms: what must never reach a client.
 *
 * Terms shorter than 3 characters after normalisation are dropped, and so is a single generic word ("trading",
 * "llc") on its own; a whole name is never dropped.
 */

/** Words that never identify anyone on their own. */
export const IDENTITY_STOP_WORDS: ReadonlySet<string> = new Set([
  'llc',
  'fze',
  'fzco',
  'fzc',
  'fzllc',
  'co',
  'company',
  'trading',
  'services',
  'the',
  'and',
  'of',
  'ltd',
  'limited',
  'wll',
  'est',
  'inc',
  'gmbh',
  'corp',
  'corporation',
  'group',
  'plc',
  'spa',
  'srl',
  'bv',
  'ag',
  'international',
  'industries',
  'industrial',
  'engineering',
])

/** Mailbox names that are on every company's domain: never a term alone. */
const GENERIC_LOCAL_PARTS = new Set([
  'info',
  'sales',
  'admin',
  'contact',
  'office',
  'purchase',
  'purchasing',
  'procurement',
  'enquiry',
  'enquiries',
  'inquiry',
  'support',
  'accounts',
  'account',
  'mail',
  'noreply',
  'service',
  'team',
  'hello',
  'quotes',
  'rfq',
])

const list = z.array(z.string().max(2_000)).max(2_000).default([])

export const clientIdentityFactsSchema = z.strictObject({
  companyName: z.string().max(500).nullable().default(null),
  aliases: list,
  domains: list,
  emails: list,
  contactNames: list,
  phones: list,
  clientRefs: list,
  clientPartNos: list,
  sites: list,
  vessels: list,
  projects: list,
  enquiryRef: z.string().max(100).nullable().default(null),
})
export type ClientIdentityFacts = z.input<typeof clientIdentityFactsSchema>

export const supplierIdentityFactsSchema = z.strictObject({
  suppliers: z
    .array(
      z.strictObject({
        name: z.string().max(500),
        aliases: list,
        domains: list,
        emails: list,
        contactNames: list,
      })
    )
    .max(500)
    .default([]),
  supplierRefs: list,
  rfqRefs: list,
  /** Supplier prices as decimal strings with their currency, e.g. { amount: '1690.5', currency: 'USD' }. */
  costs: z
    .array(
      z.strictObject({
        amount: z.string().regex(/^-?\d+(\.\d+)?$/),
        currency: z.string().length(3),
      })
    )
    .max(5_000)
    .default([]),
  /** Margin figures as written for people: "18%", "18.5 %". */
  margins: list,
  internalNotes: list,
})
export type SupplierIdentityFacts = z.input<typeof supplierIdentityFactsSchema>

class Terms {
  private readonly seen = new Set<string>()
  readonly out: IdentityTerm[] = []

  add(
    raw: string | null | undefined,
    kind: IdentifierKind,
    opts: { minFuzzyLen?: number } = {}
  ): void {
    if (!raw) return
    const term = raw.trim()
    const norm = normaliseIdentity(term)
    if (norm.length < 3) return
    const toks = matchTokens(norm)
    if (toks.length === 1 && IDENTITY_STOP_WORDS.has(toks[0]!)) return
    const key = `${norm}\u0000${kind}`
    if (this.seen.has(key)) return
    this.seen.add(key)
    this.out.push({
      term,
      kind,
      ...(opts.minFuzzyLen !== undefined ? { minFuzzyLen: opts.minFuzzyLen } : {}),
    })
  }

  /** A company name, and its distinctive first word when it has one ("Kestrel" of "Kestrel Valve Co"). */
  name(raw: string | null | undefined, kind: IdentifierKind, firstWord = true): void {
    if (!raw) return
    this.add(raw, kind)
    if (!firstWord) return
    const toks = matchTokens(normaliseIdentity(raw))
    const first = toks[0]
    if (toks.length > 1 && first && first.length >= 4 && !IDENTITY_STOP_WORDS.has(first))
      this.add(first, kind)
  }

  /** The address, and its local part when that is a person's or a distinctive name. */
  email(raw: string, kind: IdentifierKind): void {
    const e = raw.trim().toLowerCase()
    this.add(e, kind)
    const local = e.split('@')[0] ?? ''
    if (local.length >= 4 && !GENERIC_LOCAL_PARTS.has(local.replace(/[^a-z]/g, '')))
      this.add(local, kind, { minFuzzyLen: 0 })
  }

  /** The domain, and its first label when distinctive ("sampleclient" of "sampleclient.example"). */
  domain(raw: string, kind: IdentifierKind): void {
    const d = raw
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/.*$/, '')
    this.add(d, kind, { minFuzzyLen: 0 })
    const label = d.split('.')[0] ?? ''
    if (label.length >= 4 && !IDENTITY_STOP_WORDS.has(label)) this.add(label, kind)
  }

  phone(raw: string): void {
    if (digitsOnly(raw).length >= 7) this.add(raw, 'phone', { minFuzzyLen: 0 })
  }
}

/**
 * `firstWord: false` for the other clients of Indus (not this enquiry's): their full names, aliases and domains
 * are enough, and a first word alone ("Gulf", "National") would block unrelated mail.
 */
export function buildClientDenyList(
  input: ClientIdentityFacts,
  opts: { firstWord?: boolean } = {}
): IdentityTerm[] {
  const f = clientIdentityFactsSchema.parse(input)
  const t = new Terms()
  const first = opts.firstWord ?? true
  t.name(f.companyName, 'company_name', first)
  for (const a of f.aliases) t.name(a, 'alias', first)
  for (const d of f.domains) t.domain(d, 'domain')
  for (const e of f.emails) t.email(e, 'email')
  for (const n of f.contactNames) t.add(n, 'contact_name')
  for (const p of f.phones) t.phone(p)
  for (const r of f.clientRefs) t.add(r, 'client_ref', { minFuzzyLen: 0 })
  for (const p of f.clientPartNos) t.add(p, 'client_part_no', { minFuzzyLen: 0 })
  for (const s of f.sites) t.add(s, 'site')
  for (const v of f.vessels) t.add(v, 'vessel')
  for (const p of f.projects) t.add(p, 'project')
  t.add(f.enquiryRef, 'enquiry_ref', { minFuzzyLen: 0 })
  return t.out
}

/** "1690.5" USD → "1,690.50", "1690.50", "1690.5" (each also written with its currency code). */
export function costVariants(amount: string, currency: string): string[] {
  const n = Number(amount)
  const fixed = n.toFixed(2)
  const [int, dec] = fixed.split('.') as [string, string]
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const forms = new Set([`${grouped}.${dec}`, fixed, amount])
  if (dec === '00') forms.add(grouped)
  const out: string[] = []
  for (const f of forms) out.push(f, `${currency.toUpperCase()} ${f}`)
  return out
}

export function buildSupplierFactsDenyList(input: SupplierIdentityFacts): IdentityTerm[] {
  const f = supplierIdentityFactsSchema.parse(input)
  const t = new Terms()
  for (const s of f.suppliers) {
    t.name(s.name, 'supplier_name')
    for (const a of s.aliases) t.name(a, 'supplier_name')
    for (const d of s.domains) t.domain(d, 'supplier_domain')
    for (const e of s.emails) t.email(e, 'supplier_email')
    for (const n of s.contactNames) t.add(n, 'supplier_name')
  }
  for (const r of f.supplierRefs) t.add(r, 'supplier_ref', { minFuzzyLen: 0 })
  for (const r of f.rfqRefs) t.add(r, 'rfq_ref', { minFuzzyLen: 0 })
  for (const c of f.costs) {
    // A round small figure ("12.00") is too common to block on; costs from three digits up.
    if (Math.abs(Number(c.amount)) < 100) continue
    for (const v of costVariants(c.amount, c.currency)) t.add(v, 'cost', { minFuzzyLen: 0 })
  }
  for (const m of f.margins) t.add(m, 'margin', { minFuzzyLen: 0 })
  for (const n of f.internalNotes)
    for (const sentence of n.split(/(?<=[.!?;])\s+|\n+/)) {
      if (matchTokens(normaliseIdentity(sentence)).length >= 3)
        t.add(sentence, 'internal_note', { minFuzzyLen: 0 })
    }
  return t.out
}
