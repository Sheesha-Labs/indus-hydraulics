import { domainOf } from '../mail/headers'
import { isPublicMailDomain } from '../mail/public-domains'

/**
 * Who a website visitor is (S19-T03): the decision over what the Ops directory already holds. Pure; the lookups
 * live in apps/ops (server/intake/process.ts) and hand their rows in.
 *
 *   contact_email   a contact with this exact address (strongest; names the contact too)
 *   contact_phone   a contact with this E.164 phone
 *   domain          a company whose domains include the visitor's, never a public webmail domain
 *
 * One company → that company (and the contact when one matched). Several → a contact match decides when it names
 * one company; otherwise unsure, and nothing is guessed: the enquiry is created without a client and the pane
 * says so. None → a new company (source website) and contact are created.
 */
export type WebsiteMatchBasis = 'contact_email' | 'contact_phone' | 'domain'

export interface WebsiteMatchRow {
  companyId: string
  companyName: string
  contactId: string | null
  basis: WebsiteMatchBasis
}

export type WebsiteClientMatch =
  | {
      kind: 'matched'
      companyId: string
      companyName: string
      contactId: string | null
      basis: WebsiteMatchBasis[]
    }
  | { kind: 'unsure'; candidates: Array<{ companyId: string; companyName: string }> }
  | { kind: 'new' }

/** The domain a visitor's address may match a company on; null for public webmail. */
export function matchableDomain(email: string): string | null {
  const d = domainOf(email)
  return d && !isPublicMailDomain(d) ? d : null
}

const ORDER: WebsiteMatchBasis[] = ['contact_email', 'contact_phone', 'domain']

export function decideWebsiteClient(rows: readonly WebsiteMatchRow[]): WebsiteClientMatch {
  if (!rows.length) return { kind: 'new' }
  const by = new Map<string, WebsiteMatchRow[]>()
  for (const r of rows) by.set(r.companyId, [...(by.get(r.companyId) ?? []), r])
  const pick = (id: string): WebsiteClientMatch => {
    const ev = by.get(id)!
    const contact =
      ev.find((e) => e.basis === 'contact_email' && e.contactId) ??
      ev.find((e) => e.basis === 'contact_phone' && e.contactId)
    return {
      kind: 'matched',
      companyId: id,
      companyName: ev[0]!.companyName,
      contactId: contact?.contactId ?? null,
      basis: ORDER.filter((b) => ev.some((e) => e.basis === b)),
    }
  }
  if (by.size === 1) return pick([...by.keys()][0]!)
  for (const basis of ['contact_email', 'contact_phone'] as const) {
    const named = [...by.entries()].filter(([, ev]) => ev.some((e) => e.basis === basis))
    if (named.length === 1) return pick(named[0]![0])
    if (named.length > 1) break
  }
  return {
    kind: 'unsure',
    candidates: [...by.entries()]
      .sort((a, b) => a[1][0]!.companyName.localeCompare(b[1][0]!.companyName))
      .slice(0, 3)
      .map(([companyId, ev]) => ({ companyId, companyName: ev[0]!.companyName })),
  }
}

/** "Known contact", "Known phone", "Known domain", "New client" for the timeline (board 233). */
export function websiteMatchLabel(m: WebsiteClientMatch): string {
  if (m.kind === 'new') return 'New client'
  if (m.kind === 'unsure') return `Unsure: ${m.candidates.length} companies match`
  return m.basis[0] === 'contact_email'
    ? 'Known contact'
    : m.basis[0] === 'contact_phone'
      ? 'Known phone'
      : 'Known domain'
}

/** A company name for a visitor who gave none: their mail domain, else their own name. */
export function websiteCompanyName(i: {
  company?: string | null | undefined
  email: string
  name: string
}) {
  const typed = i.company?.trim()
  if (typed) return typed.slice(0, 200)
  const d = matchableDomain(i.email)
  return (d ?? i.name.trim()).slice(0, 200) || 'Website visitor'
}
