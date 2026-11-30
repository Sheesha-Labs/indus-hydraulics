import { registrableDomain } from '../directory/domains'
import { normaliseCompanyName } from '../directory/names'

/**
 * Is a research candidate already in the directory? (S13-T01, board 124 "Already known · merged", board 127 "Same
 * supplier, two names".) Matched by registrable domain, phone (digits with country code), trade licence number,
 * or a close name (trigram similarity ≥ 0.8 after legal suffixes are removed) in the same country. Pure.
 */

/** Digits only, with a leading country code when the number was written with "+" or "00". */
export function phoneKey(phone: string): string | null {
  const t = phone.trim()
  const digits = t.replace(/\D/g, '')
  if (digits.length < 8) return null
  if (t.startsWith('+')) return digits
  if (digits.startsWith('00')) return digits.slice(2)
  return digits
}

function trigrams(s: string): Set<string> {
  const p = `  ${s} `
  const out = new Set<string>()
  for (let i = 0; i < p.length - 2; i++) out.add(p.slice(i, i + 3))
  return out
}

/** Jaccard similarity of character trigrams of the normalised names, 0..1. */
export function trigramSimilarity(a: string, b: string): number {
  const x = trigrams(normaliseCompanyName(a))
  const y = trigrams(normaliseCompanyName(b))
  if (!x.size || !y.size) return 0
  let common = 0
  for (const t of x) if (y.has(t)) common++
  return common / (x.size + y.size - common)
}

export interface DedupeSubject {
  name: string
  website: string | null
  country: string | null
  phones: readonly string[]
  licenceNo?: string | null
}

export interface KnownCompany extends DedupeSubject {
  companyId: string
  /** Extra domains on the record (email domains, older sites). */
  domains?: readonly string[]
}

export type DedupeReason = 'domain' | 'phone' | 'licence' | 'name'

export const NAME_SIMILARITY = 0.8

export function matchDirectory(
  c: DedupeSubject,
  known: readonly KnownCompany[]
): { companyId: string; reason: DedupeReason } | null {
  const domain = c.website ? registrableDomain(c.website) : null
  const phones = new Set(c.phones.map(phoneKey).filter((p): p is string => p !== null))
  const licence = c.licenceNo?.replace(/\s+/g, '').toLowerCase() || null

  for (const k of known) {
    const kDomains = [k.website, ...(k.domains ?? [])]
      .filter((d): d is string => !!d)
      .map(registrableDomain)
    if (domain && kDomains.includes(domain)) return { companyId: k.companyId, reason: 'domain' }
  }
  for (const k of known) {
    if (k.phones.some((p) => phones.has(phoneKey(p) ?? '')))
      return { companyId: k.companyId, reason: 'phone' }
  }
  if (licence) {
    for (const k of known) {
      if (k.licenceNo && k.licenceNo.replace(/\s+/g, '').toLowerCase() === licence)
        return { companyId: k.companyId, reason: 'licence' }
    }
  }
  if (c.country) {
    let best: { companyId: string; s: number } | null = null
    for (const k of known) {
      if (k.country !== c.country) continue
      const s = trigramSimilarity(c.name, k.name)
      if (s >= NAME_SIMILARITY && (!best || s > best.s)) best = { companyId: k.companyId, s }
    }
    if (best) return { companyId: best.companyId, reason: 'name' }
  }
  return null
}
