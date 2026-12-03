import { normaliseCompanyName } from '../directory/names'

/**
 * Zoho Books contacts (S20-T01, 08-map-integrations §4.3, §4.6). Pure.
 *
 * - matchZohoContact: an Ops company to an existing Zoho contact, by email domain first, then TRN, then the exact
 *   (normalised) name. Several matches at the same level are ambiguous: nothing is created or linked.
 * - buildContactPayload: what Ops would create. Bank details are never synced (§4.6); the input type has no place
 *   for them and a stray key is refused.
 */
export interface ZohoContactLite {
  contact_id: string
  contact_name: string
  company_name?: string
  email?: string
  website?: string
  tax_reg_no?: string
  contact_persons?: Array<{ email?: string }>
}

export interface CompanyForZoho {
  name: string
  domains: string[]
  trn?: string | null
  country?: string | null
  kind: 'customer' | 'vendor'
  email?: string | null
  website?: string | null
  currency?: string | null
  contacts?: Array<{
    firstName?: string
    lastName?: string
    email?: string
    phone?: string
    primary?: boolean
  }>
}

export type ContactMatch =
  | { kind: 'domain' | 'trn' | 'name'; zohoId: string }
  | { kind: 'ambiguous'; level: 'domain' | 'trn' | 'name'; zohoIds: string[] }
  | null

const GCC = new Set(['SA', 'KW', 'QA', 'BH', 'OM'])

const domainOf = (email?: string) => email?.split('@')[1]?.trim().toLowerCase() ?? null
const hostOf = (url?: string) => {
  if (!url) return null
  try {
    return new URL(/^https?:/i.test(url) ? url : `https://${url}`).hostname
      .replace(/^www\./, '')
      .toLowerCase()
  } catch {
    return null
  }
}

export function matchZohoContact(
  company: CompanyForZoho,
  contacts: readonly ZohoContactLite[]
): ContactMatch {
  const pick = (
    level: 'domain' | 'trn' | 'name',
    hits: ZohoContactLite[]
  ): ContactMatch | undefined => {
    const ids = [...new Set(hits.map((h) => h.contact_id))]
    if (ids.length === 1) return { kind: level, zohoId: ids[0]! }
    if (ids.length > 1) return { kind: 'ambiguous', level, zohoIds: ids }
    return undefined
  }
  const domains = new Set(company.domains.map((d) => d.toLowerCase()))
  if (domains.size) {
    const hits = contacts.filter((c) => {
      const ds = [
        domainOf(c.email),
        hostOf(c.website),
        ...(c.contact_persons ?? []).map((p) => domainOf(p.email)),
      ]
      return ds.some((d) => d && domains.has(d))
    })
    const r = pick('domain', hits)
    if (r) return r
  }
  const trn = company.trn?.replace(/\D/g, '')
  if (trn) {
    const r = pick(
      'trn',
      contacts.filter((c) => c.tax_reg_no?.replace(/\D/g, '') === trn)
    )
    if (r) return r
  }
  const name = normaliseCompanyName(company.name)
  if (name) {
    const r = pick(
      'name',
      contacts.filter(
        (c) =>
          normaliseCompanyName(c.contact_name) === name ||
          (c.company_name ? normaliseCompanyName(c.company_name) === name : false)
      )
    )
    if (r) return r
  }
  return null
}

export interface ZohoContactPayload {
  contact_name: string
  company_name: string
  contact_type: 'customer' | 'vendor'
  website?: string
  currency_code?: string
  tax_treatment?: string
  tax_reg_no?: string
  place_of_contact?: string
  contact_persons?: Array<{
    first_name?: string
    last_name?: string
    email?: string
    phone?: string
    is_primary_contact?: boolean
  }>
}

const BANK_KEYS = ['iban', 'bank', 'bankName', 'accountNumber', 'swift', 'bic']

/** Zoho UAE tax treatment by country and TRN. Values per Zoho Books UAE; confirm at build time in one place. */
export const ZOHO_TAX_TREATMENT = {
  uaeRegistered: 'vat_registered',
  uaeNotRegistered: 'vat_not_registered',
  gccRegistered: 'gcc_vat_registered',
  gccNotRegistered: 'gcc_vat_not_registered',
  nonGcc: 'non_gcc',
} as const

export function taxTreatmentFor(
  country: string | null | undefined,
  trn: string | null | undefined
): string {
  const c = country?.toUpperCase() ?? 'AE'
  const has = !!trn?.replace(/\D/g, '')
  if (c === 'AE')
    return has ? ZOHO_TAX_TREATMENT.uaeRegistered : ZOHO_TAX_TREATMENT.uaeNotRegistered
  if (GCC.has(c))
    return has ? ZOHO_TAX_TREATMENT.gccRegistered : ZOHO_TAX_TREATMENT.gccNotRegistered
  return ZOHO_TAX_TREATMENT.nonGcc
}

export type ContactBuild = { ok: true; payload: ZohoContactPayload } | { ok: false; error: string }

export function buildContactPayload(company: CompanyForZoho): ContactBuild {
  const stray = Object.keys(company).find((k) => BANK_KEYS.includes(k))
  if (stray) return { ok: false, error: 'Bank details are never sent to Zoho.' }
  const name = company.name.trim()
  if (!name) return { ok: false, error: 'The company has no name.' }
  const trn = company.trn?.replace(/\D/g, '') || undefined
  const website =
    company.website ?? (company.domains[0] ? `https://${company.domains[0]}` : undefined)
  const persons = (company.contacts ?? [])
    .filter((p) => p.email || p.phone)
    .slice(0, 10)
    .map((p, i) => ({
      ...(p.firstName ? { first_name: p.firstName } : {}),
      ...(p.lastName ? { last_name: p.lastName } : {}),
      ...(p.email ? { email: p.email } : {}),
      ...(p.phone ? { phone: p.phone } : {}),
      is_primary_contact: p.primary ?? i === 0,
    }))
  return {
    ok: true,
    payload: {
      contact_name: name.slice(0, 200),
      company_name: name.slice(0, 200),
      contact_type: company.kind,
      ...(website ? { website } : {}),
      ...(company.currency ? { currency_code: company.currency.toUpperCase() } : {}),
      tax_treatment: taxTreatmentFor(company.country, trn),
      ...(trn ? { tax_reg_no: trn } : {}),
      ...(persons.length ? { contact_persons: persons } : {}),
    },
  }
}
