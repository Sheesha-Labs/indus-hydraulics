import 'server-only'
import {
  buildClientDenyList,
  buildSupplierFactsDenyList,
  type ClientIdentityFacts,
  type IdentityTerm,
  type SupplierIdentityFacts,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
export { factLines } from './fact-lines'

/**
 * The identifying facts of an enquiry's counterparties (S12-T01b, ADR-13), read for the identifier check:
 *
 *   loadClientIdentityFacts    the enquiry's client in full (company, aliases, domains, phone, contacts, client ref,
 *                              part numbers and item codes, delivery point, the ENQ ref) plus every other client's
 *                              name, aliases and domains, so no client of Indus is ever named to a supplier. A
 *                              recipient that is itself a client is exempted from its own terms by the caller.
 *   loadSupplierIdentityFacts  every supplier asked or quoting on the enquiry (names, aliases, domains, contacts),
 *                              their quote refs, the IH-RFQ refs and the quoted prices: what never reaches the client.
 *
 * Two queries each, columns selected; plain data out (ops-core builds the terms).
 */
type Db = Pick<Prisma.TransactionClient, 'enquiry' | 'company'>

/** Words of a delivery point that is only a UAE place: our own delivery city names no client. */
const GENERIC_PLACE = new Set([
  'dubai',
  'uae',
  'u',
  'a',
  'e',
  'united',
  'arab',
  'emirates',
  'abu',
  'dhabi',
  'sharjah',
  'jebel',
  'ali',
  'ajman',
  'fujairah',
  'ras',
  'al',
  'khaimah',
  'umm',
  'quwain',
  'jafza',
  'port',
  'airport',
  'warehouse',
  'our',
])

/** The client's site, or null when the delivery point is only a generic UAE place ("Dubai, UAE"). */
export function clientSite(deliveryPoint: string | null): string | null {
  const p = deliveryPoint?.trim()
  if (!p) return null
  const words = p
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)
  return words.length && words.every((w) => GENERIC_PLACE.has(w)) ? null : p
}

export async function loadClientIdentityFacts(
  enquiryId: string | null,
  db: Db = opsDb
): Promise<{ facts: ClientIdentityFacts; others: ClientIdentityFacts[]; clientId: string | null }> {
  const [enquiry, clients] = await Promise.all([
    enquiryId
      ? db.enquiry.findUnique({
          where: { id: enquiryId },
          select: {
            ref: true,
            clientRef: true,
            deliveryPoint: true,
            clientId: true,
            client: {
              select: {
                name: true,
                aliases: true,
                domains: true,
                phone: true,
                contacts: {
                  where: { archivedAt: null },
                  select: { name: true, email: true, phone: true },
                },
              },
            },
            lines: { select: { clientPartNo: true, clientItemCode: true } },
          },
        })
      : null,
    db.company.findMany({
      where: { isClient: true, mergedIntoId: null },
      select: { id: true, name: true, aliases: true, domains: true },
    }),
  ])
  const c = enquiry?.client ?? null
  const facts: ClientIdentityFacts = {
    companyName: c?.name ?? null,
    aliases: c?.aliases ?? [],
    domains: c?.domains ?? [],
    emails: (c?.contacts ?? []).map((k) => k.email).filter((e): e is string => !!e),
    contactNames: (c?.contacts ?? []).map((k) => k.name).filter((n): n is string => !!n),
    phones: [c?.phone, ...(c?.contacts ?? []).map((k) => k.phone)].filter((p): p is string => !!p),
    clientRefs: enquiry?.clientRef ? [enquiry.clientRef] : [],
    clientPartNos: (enquiry?.lines ?? [])
      .flatMap((l) => [l.clientPartNo, l.clientItemCode])
      .filter((p): p is string => !!p),
    sites: clientSite(enquiry?.deliveryPoint ?? null) ? [enquiry!.deliveryPoint!] : [],
    enquiryRef: enquiry?.ref ?? null,
  }
  const others = clients
    .filter((k) => k.id !== enquiry?.clientId)
    .map((k) => ({ companyName: k.name, aliases: k.aliases, domains: k.domains }))
  return { facts, others, clientId: enquiry?.clientId ?? null }
}

/** The client deny list for a supplier-bound message: the enquiry's client in full, other clients by name. */
export async function clientDenyTerms(
  enquiryId: string | null,
  opts: { exemptCompanyId?: string | null } = {},
  db: Db = opsDb
): Promise<{ terms: IdentityTerm[]; facts: ClientIdentityFacts }> {
  const { facts, others } = await loadClientIdentityFacts(enquiryId, db)
  const own = opts.exemptCompanyId
    ? await db.company.findUnique({
        where: { id: opts.exemptCompanyId },
        select: { name: true, aliases: true, domains: true },
      })
    : null
  const exempt = new Set(
    own ? [own.name, ...own.aliases, ...own.domains].map((t) => t.trim().toLowerCase()) : []
  )
  const terms = [
    ...buildClientDenyList(facts),
    ...others.flatMap((o) => buildClientDenyList(o, { firstWord: false })),
  ].filter((t) => !exempt.has(t.term.trim().toLowerCase()))
  return { terms, facts }
}

export async function loadSupplierIdentityFacts(
  enquiryId: string,
  db: Pick<Prisma.TransactionClient, 'supplierRfq' | 'supplierQuote'> = opsDb
): Promise<SupplierIdentityFacts> {
  const supplierSelect = {
    name: true,
    aliases: true,
    domains: true,
    notes: true,
    contacts: { where: { archivedAt: null }, select: { name: true, email: true } },
  } satisfies Prisma.CompanySelect
  const [rfqs, quotes] = await Promise.all([
    db.supplierRfq.findMany({
      where: { enquiryId },
      select: { ref: true, recipients: { select: { supplier: { select: supplierSelect } } } },
    }),
    db.supplierQuote.findMany({
      where: { enquiryId },
      select: {
        supplierRef: true,
        currency: true,
        supplier: { select: supplierSelect },
        lines: { select: { unitPrice: true } },
      },
    }),
  ])
  const companies = new Map<string, (typeof quotes)[number]['supplier']>()
  for (const r of rfqs) for (const x of r.recipients) companies.set(x.supplier.name, x.supplier)
  for (const q of quotes) companies.set(q.supplier.name, q.supplier)
  return {
    suppliers: [...companies.values()].map((s) => ({
      name: s.name,
      aliases: s.aliases,
      domains: s.domains,
      emails: s.contacts.map((k) => k.email).filter((e): e is string => !!e),
      contactNames: s.contacts.map((k) => k.name).filter((n): n is string => !!n),
    })),
    supplierRefs: quotes.map((q) => q.supplierRef).filter((r): r is string => !!r),
    rfqRefs: rfqs.map((r) => r.ref),
    costs: quotes.flatMap((q) =>
      q.currency
        ? q.lines
            .filter((l) => l.unitPrice !== null)
            .map((l) => ({ amount: l.unitPrice!.toString(), currency: q.currency! }))
        : []
    ),
    margins: [],
    internalNotes: [...companies.values()].map((s) => s.notes).filter((n): n is string => !!n),
  }
}

export async function supplierDenyTerms(enquiryId: string): Promise<{
  terms: IdentityTerm[]
  facts: SupplierIdentityFacts
}> {
  const facts = await loadSupplierIdentityFacts(enquiryId)
  return { terms: buildSupplierFactsDenyList(facts), facts }
}
