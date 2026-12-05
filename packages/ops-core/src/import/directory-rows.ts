import { normaliseCompanyName } from '../directory/names'
import { importConfidence, type ImportConfidence } from './confidence'

/**
 * Directory rows dropped into a history import (board 116, 2026-12-05): a spreadsheet (CSV, XLSX or XLS) whose
 * header names the directory columns becomes company candidates on board 118 instead of an enquiry. One row per
 * contact; the company columns repeat on each of its rows. Companies are grouped by domain (else by normalised name),
 * so a list kept by a person lands as one company with its contacts, and meets the same company read from mail on
 * accept (same domain: the existing company is reused and its blanks filled).
 *
 * Required columns: name, type, and domain or contact_email. Header matching ignores case, spaces and underscores.
 */
export const DIRECTORY_COLUMNS = [
  'name',
  'type',
  'domain',
  'website',
  'country',
  'city',
  'phone',
  'contact_name',
  'contact_email',
  'contact_phone',
  'contact_role',
  'categories',
  'refs',
  'first_contacted',
  'last_contacted',
  'replied',
  'notes',
] as const
export type DirectoryColumn = (typeof DIRECTORY_COLUMNS)[number]

export type DirectoryType = 'client' | 'supplier' | 'principal' | 'forwarder'

export interface DirectoryCompany {
  /** `domain:<d>` or `name:<normalised>`: the candidate's source key. */
  key: string
  payload: {
    name: string
    type: DirectoryType
    domains: string[]
    website: string | null
    country: string | null
    city: string | null
    phone: string | null
    categories: string[]
    refs: string[]
    notes: string | null
    contacts: Array<{ name?: string; email?: string; phone?: string; role?: string }>
    seen: { first: string | null; last: string | null }
    replied: boolean | null
  }
  confidence: ImportConfidence
  /** Why a row is not Sure ("type", "personal_domain", "no_domain"). */
  ask: string[]
}

const PERSONAL = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.in',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'aol.com',
  '163.com',
  '126.com',
  'qq.com',
  'sina.com',
  'foxmail.com',
  'yandex.ru',
  'mail.ru',
  'rediffmail.com',
  'proton.me',
  'protonmail.com',
])

const COUNTRIES: Record<string, string> = {
  uae: 'AE',
  'united arab emirates': 'AE',
  'saudi arabia': 'SA',
  ksa: 'SA',
  oman: 'OM',
  qatar: 'QA',
  kuwait: 'KW',
  bahrain: 'BH',
  iraq: 'IQ',
  iran: 'IR',
  jordan: 'JO',
  lebanon: 'LB',
  egypt: 'EG',
  india: 'IN',
  pakistan: 'PK',
  bangladesh: 'BD',
  'sri lanka': 'LK',
  china: 'CN',
  prc: 'CN',
  'hong kong': 'HK',
  taiwan: 'TW',
  japan: 'JP',
  'south korea': 'KR',
  korea: 'KR',
  singapore: 'SG',
  malaysia: 'MY',
  indonesia: 'ID',
  thailand: 'TH',
  vietnam: 'VN',
  philippines: 'PH',
  usa: 'US',
  us: 'US',
  'united states': 'US',
  'united states of america': 'US',
  canada: 'CA',
  mexico: 'MX',
  brazil: 'BR',
  uk: 'GB',
  'united kingdom': 'GB',
  england: 'GB',
  ireland: 'IE',
  germany: 'DE',
  france: 'FR',
  italy: 'IT',
  spain: 'ES',
  portugal: 'PT',
  netherlands: 'NL',
  belgium: 'BE',
  switzerland: 'CH',
  austria: 'AT',
  denmark: 'DK',
  norway: 'NO',
  sweden: 'SE',
  finland: 'FI',
  poland: 'PL',
  'czech republic': 'CZ',
  czechia: 'CZ',
  slovakia: 'SK',
  hungary: 'HU',
  romania: 'RO',
  bulgaria: 'BG',
  greece: 'GR',
  turkey: 'TR',
  türkiye: 'TR',
  turkiye: 'TR',
  russia: 'RU',
  ukraine: 'UA',
  kazakhstan: 'KZ',
  lithuania: 'LT',
  israel: 'IL',
  nigeria: 'NG',
  'south africa': 'ZA',
  algeria: 'DZ',
  morocco: 'MA',
  tunisia: 'TN',
  zimbabwe: 'ZW',
  australia: 'AU',
  'new zealand': 'NZ',
}

/** A country as ISO 3166 alpha-2: two letters kept, common names mapped, anything else null. */
export function countryCode(v: string | null | undefined): string | null {
  const s = (v ?? '').trim()
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase()
  return COUNTRIES[s.toLowerCase()] ?? null
}

const norm = (h: string) =>
  h
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '_')

/** Column positions when the header is a directory header, else null. */
export function directoryHeader(
  header: readonly string[]
): Partial<Record<DirectoryColumn, number>> | null {
  const at: Partial<Record<DirectoryColumn, number>> = {}
  header.forEach((h, i) => {
    const k = norm(h) as DirectoryColumn
    if ((DIRECTORY_COLUMNS as readonly string[]).includes(k) && at[k] === undefined) at[k] = i
  })
  if (at.name === undefined || at.type === undefined) return null
  if (at.domain === undefined && at.contact_email === undefined) return null
  return at
}

const cleanDomain = (v: string) =>
  v
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '')

const isoDate = (v: string): string | null =>
  /^\d{4}-\d{2}-\d{2}/.test(v.trim()) ? v.trim().slice(0, 10) : null
const list = (v: string) =>
  v
    .split(/[;,]/)
    .map((x) => x.trim())
    .filter(Boolean)

function typeOf(v: string): DirectoryType | null {
  const t = v.trim().toLowerCase()
  if (t === 'client' || t === 'customer') return 'client'
  if (t === 'supplier' || t === 'vendor') return 'supplier'
  if (t === 'principal' || t === 'agency' || t === 'maker') return 'principal'
  if (t === 'forwarder' || t === 'freight forwarder' || t === 'logistics') return 'forwarder'
  return null
}

/** Rows (header excluded) → one candidate per company. Rows without a name are dropped. */
export function directoryCompanies(
  rows: readonly (readonly string[])[],
  at: Partial<Record<DirectoryColumn, number>>
): DirectoryCompany[] {
  const cell = (r: readonly string[], k: DirectoryColumn) =>
    at[k] === undefined ? '' : String(r[at[k]!] ?? '').trim()
  const by = new Map<string, DirectoryCompany & { typeKnown: boolean; typeConflict: boolean }>()
  for (const r of rows) {
    const name = cell(r, 'name')
    if (!name) continue
    const email = cell(r, 'contact_email').toLowerCase()
    const emailDomain = email.includes('@') ? email.split('@')[1]! : ''
    let domain = cleanDomain(cell(r, 'domain'))
    if (!domain && emailDomain && !PERSONAL.has(emailDomain)) domain = emailDomain
    if (PERSONAL.has(domain)) domain = ''
    const key = domain ? `domain:${domain}` : `name:${normaliseCompanyName(name)}`
    const type = typeOf(cell(r, 'type'))
    const c =
      by.get(key) ??
      ({
        key,
        payload: {
          name,
          type: type ?? 'supplier',
          domains: domain ? [domain] : [],
          website: null,
          country: null,
          city: null,
          phone: null,
          categories: [],
          refs: [],
          notes: null,
          contacts: [],
          seen: { first: null, last: null },
          replied: null,
        },
        confidence: 'unsure',
        ask: [],
        typeKnown: !!type,
        typeConflict: false,
      } as DirectoryCompany & { typeKnown: boolean; typeConflict: boolean })
    const p = c.payload
    if (type && c.typeKnown && type !== p.type) {
      // A principal listed again as a supplier stays a principal; any other disagreement asks.
      if (!(p.type === 'principal' && type === 'supplier')) {
        if (type === 'principal') p.type = 'principal'
        else c.typeConflict = true
      }
    } else if (type && !c.typeKnown) {
      p.type = type
      c.typeKnown = true
    }
    p.website ??= cell(r, 'website') || null
    p.country ??= countryCode(cell(r, 'country'))
    p.city ??= cell(r, 'city') || null
    p.phone ??= cell(r, 'phone') || null
    p.notes ??= cell(r, 'notes') || null
    p.categories = [...new Set([...p.categories, ...list(cell(r, 'categories'))])]
    p.refs = [...new Set([...p.refs, ...list(cell(r, 'refs'))])]
    const first = isoDate(cell(r, 'first_contacted'))
    const last = isoDate(cell(r, 'last_contacted'))
    if (first && (!p.seen.first || first < p.seen.first)) p.seen.first = first
    if (last && (!p.seen.last || last > p.seen.last)) p.seen.last = last
    const replied = cell(r, 'replied').toUpperCase()
    if (replied === 'Y') p.replied = true
    else if (replied === 'N' && p.replied === null) p.replied = false
    const contactName = cell(r, 'contact_name')
    const contactPhone = cell(r, 'contact_phone')
    if (
      (email || contactPhone) &&
      p.contacts.length < 20 &&
      !p.contacts.some((x) => email && x.email === email)
    )
      p.contacts.push({
        ...(contactName ? { name: contactName } : {}),
        ...(email ? { email } : {}),
        ...(contactPhone ? { phone: contactPhone } : {}),
        ...(cell(r, 'contact_role') ? { role: cell(r, 'contact_role') } : {}),
      })
    by.set(key, c)
  }
  return [...by.values()].map(({ typeKnown, typeConflict, ...c }) => {
    const domain = c.payload.domains[0] ?? null
    const ask = [...(!typeKnown || typeConflict ? ['type'] : []), ...(domain ? [] : ['no_domain'])]
    const domainMatch = !!domain && c.payload.contacts.some((x) => x.email?.endsWith(`@${domain}`))
    const confidence = importConfidence({
      personRecorded: true,
      domainMatch,
      conflicting: typeConflict,
      flagged: ask.length > 0,
    })
    return { ...c, ask, confidence }
  })
}
