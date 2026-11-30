import 'server-only'
import type { FoundContact } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'

/**
 * Board 126 · a supplier added from research (S13-T06): where it came from (run, enquiry, group, who added it and
 * when), its type (the Assistant's guess until a person confirms it), the website and its priority when found;
 * every contact with its evidence (verified on a page Ops fetched, or directory only — never used for sending); and
 * the categories so far (line cards and quotes).
 */
export interface ResearchProvenance {
  supplierId: string
  runDate: string
  enquiryRef: string
  groupLabel: string | null
  addedBy: string | null
  addedAt: string | null
  place: string
  type: string
  typeConfirmedBy: string | null
  website: string | null
  domain: string | null
  priority: string | null
  contacts: Array<{ key: string; value: string; verified: boolean; detail: string; href: string | null; hrefLabel: string }>
  categories: string[]
}

const D = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short' })
const T = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false })
const day = (d: Date) => D.format(d).replace('Sept', 'Sep')
const time = (d: Date) => T.format(d)

const TYPE: Record<string, string> = {
  manufacturer: 'Manufacturer',
  principal: 'Principal',
  oem: 'OEM',
  distributor: 'Distributor',
  stockist: 'Stockist',
  trader: 'Trader',
  local_shop: 'Local shop',
  forwarder: 'Forwarder',
  marketplace: 'Marketplace store',
  unknown: 'Type unknown',
}

const COUNTRY: Record<string, string> = { AE: 'UAE', SA: 'KSA', IN: 'India', CN: 'China', OM: 'Oman', QA: 'Qatar', BH: 'Bahrain', KW: 'Kuwait' }

export async function getResearchProvenance(supplierId: string): Promise<ResearchProvenance | null> {
  const c = await opsDb.company.findUnique({
    where: { id: supplierId },
    select: {
      id: true,
      source: true,
      website: true,
      primaryDomain: true,
      country: true,
      city: true,
      supplierProfile: { select: { tier: true, type: true, foundByRunId: true, foundPriority: true, typeConfirmedById: true } },
      contacts: { where: { archivedAt: null }, select: { email: true, phone: true, sourceKind: true, sourceUrl: true, verifiedAt: true } },
      lineCards: { where: { status: 'active' }, select: { brand: true, trade: { select: { name: true } } } },
    },
  })
  const p = c?.supplierProfile
  if (!c || !p || p.tier !== 'contact_only' || c.source !== 'research' || !p.foundByRunId) return null
  const [run, candidate, confirmer] = await Promise.all([
    opsDb.researchRun.findUnique({
      where: { id: p.foundByRunId },
      select: { startedAt: true, enquiry: { select: { ref: true } } },
    }),
    opsDb.researchCandidate.findFirst({
      where: { runId: p.foundByRunId, companyId: supplierId },
      orderBy: { createdAt: 'desc' },
      select: { contacts: true, reason: true, decidedById: true, tradeGroup: { select: { position: true, name: true } }, createdAt: true },
    }),
    p.typeConfirmedById ? opsDb.user.findUnique({ where: { id: p.typeConfirmedById }, select: { initials: true } }) : null,
  ])
  if (!run) return null
  const adder = candidate?.decidedById
    ? await opsDb.user.findUnique({ where: { id: candidate.decidedById }, select: { initials: true } })
    : null
  const found = ((candidate?.contacts ?? []) as unknown as FoundContact[])
  const label = (u: string | null, fallback: string) => (u ? fallback : 'Directory')
  const contacts: ResearchProvenance['contacts'] = []
  for (const f of found) {
    contacts.push({
      key: `${f.kind}:${f.value}`,
      value: f.value,
      verified: f.verification === 'on_page',
      detail:
        f.verification === 'on_page'
          ? `Verified on page · ${f.label ?? 'Page'}${f.fetchedAt ? `, fetched ${day(new Date(f.fetchedAt))} ${time(new Date(f.fetchedAt))}` : ''}`
          : 'Found in directory only · not on their site',
      href: f.sourceUrl,
      hrefLabel: f.verification === 'on_page' ? (f.label ?? 'Page') : label(f.sourceUrl, 'Directory'),
    })
  }
  // Contacts added later by a person or from mail are on the record too.
  for (const k of c.contacts) {
    const value = k.email ?? k.phone
    if (!value || contacts.some((x) => x.value.toLowerCase() === value.toLowerCase())) continue
    contacts.push({
      key: `c:${value}`,
      value,
      verified: k.sourceKind !== 'directory_only',
      detail: k.sourceKind === 'verified_on_page' ? 'Verified on page' : `Added · ${k.sourceKind.replace(/_/g, ' ')}`,
      href: k.sourceUrl,
      hrefLabel: 'Page',
    })
  }
  const categories = [
    ...new Set(c.lineCards.map((l) => l.trade?.name ?? l.brand).filter((x): x is string => !!x)),
  ]
  const place = [c.country ? (COUNTRY[c.country] ?? c.country) : null, c.city].filter(Boolean).join(' · ')
  return {
    supplierId: c.id,
    runDate: run.startedAt ? day(run.startedAt) : '—',
    enquiryRef: run.enquiry.ref,
    groupLabel: candidate?.tradeGroup ? `Group ${candidate.tradeGroup.position + 1}` : null,
    addedBy: adder?.initials ?? null,
    addedAt: candidate ? time(candidate.createdAt) : null,
    place: place || '—',
    type: TYPE[p.type] ?? p.type,
    typeConfirmedBy: confirmer?.initials ?? null,
    website: c.website,
    domain: c.primaryDomain,
    priority: p.foundPriority ? `${p.foundPriority.toUpperCase()}${candidate?.reason ? ` · ${candidate.reason.replace(/\.$/, '').toLowerCase()}` : ''}` : null,
    contacts,
    categories,
  }
}

/**
 * "Send RFQ" on a supplier (board 126, S13-T06): the open enquiry in sourcing whose trade groups match the
 * supplier's line cards (newest first) → its Suppliers tab; otherwise the list of enquiries in sourcing.
 */
export async function sendRfqHref(supplierId: string): Promise<string> {
  const cards = await opsDb.supplierLineCard.findMany({
    where: { supplierId, status: 'active', tradeId: { not: null } },
    select: { tradeId: true },
  })
  const trades = cards.map((c) => c.tradeId).filter((t): t is string => !!t)
  if (trades.length) {
    const e = await opsDb.enquiry.findFirst({
      where: { stage: 'sourcing', tradeGroups: { some: { tradeId: { in: trades } } } },
      orderBy: { receivedAt: 'desc' },
      select: { ref: true },
    })
    if (e) return `/enquiries/${e.ref}/suppliers`
  }
  return '/enquiries?stage=sourcing'
}
