import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import { normaliseCompanyName } from '@indus/ops-core'
import { candidateCounts } from '../server/import/candidates'
import { numberingEvidence } from '../server/import/sources/numbers'

/**
 * Boards 118 and 119 (S20-T05): the review lists read from import candidates, 100 rows a page (Sure first, then the
 * rows that ask), with the counts for the header, the merge pairs, and the INDUS/Q evidence banner. Owner and Helper
 * only: these lists may show which client a past RFQ was for.
 */
const PAGE = 100

export type CompanyRow = {
  id: string
  name: string
  domain: string | null
  country: string | null
  contacts: number
  seen: string | null
  volume: string
  evidence: string | null
  type: string
  confidence: 'sure' | 'likely' | 'unsure'
  flag: 'merge' | 'not_a_company' | null
  zohoContact: string | null
  status: string
}

export type MergePair = { a: CompanyRow; b: CompanyRow; reason: string }

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'Asia/Dubai' })
const range = (s?: { first?: string | null; last?: string | null }) => {
  if (!s?.first && !s?.last) return null
  const f = s.first ? MONTH.format(new Date(s.first)) : null
  const l = s.last ? MONTH.format(new Date(s.last)) : null
  return f && l && f !== l ? `${f} – ${l}` : (l ?? f)
}

function row(c: { id: string; payload: Prisma.JsonValue; evidence: Prisma.JsonValue; confidence: 'sure' | 'likely' | 'unsure'; status: string; sourceKey: string }): CompanyRow {
  const p = c.payload as {
    name: string
    type: string
    domains?: string[]
    country?: string | null
    contacts?: unknown[]
    seen?: { first?: string | null; last?: string | null }
    volume?: { enquiries?: number; rfqs?: number; threads?: number }
    zohoContactId?: string | null
  }
  const v = p.volume ?? {}
  const volume = v.enquiries ? `${v.enquiries} enquiries` : v.rfqs ? `${v.rfqs} RFQs` : `${v.threads ?? 0} threads`
  const ev = Array.isArray(c.evidence) ? (c.evidence as string[])[0] ?? null : null
  return {
    id: c.id,
    name: p.name,
    domain: p.domains?.[0] ?? (c.sourceKey.startsWith('person:') ? c.sourceKey.slice(7).split('@')[1] ?? null : null),
    country: p.country ?? null,
    contacts: p.contacts?.length ?? 0,
    seen: range(p.seen),
    volume,
    evidence: ev,
    type: p.type,
    confidence: c.confidence,
    flag: p.type === 'not_a_company' ? 'not_a_company' : null,
    zohoContact: p.zohoContactId ?? null,
    status: c.status,
  }
}

export async function getReviewCompanies(jobId: string, tab: 'clients' | 'suppliers' | 'merge') {
  const all = await opsDb.importCandidate.findMany({
    where: { jobId, entity: 'company', status: 'pending' },
    orderBy: [{ confidence: 'asc' }, { id: 'asc' }],
    take: 2000,
    select: { id: true, payload: true, evidence: true, confidence: true, status: true, sourceKey: true, flags: true },
  })
  const rows = all.map(row)
  // Merge pairs: the same Zoho contact, the same normalised name, or the same domain from two sources.
  const pairs: MergePair[] = []
  const separate = new Map(all.map((c) => [c.id, new Set(((c.flags as { separateFrom?: string[] } | null)?.separateFrom ?? []))]))
  const by = new Map<string, CompanyRow[]>()
  for (const r of rows) {
    for (const k of [r.zohoContact ? `z:${r.zohoContact}` : null, r.type !== 'not_a_company' ? `n:${normaliseCompanyName(r.name)}` : null, r.domain ? `d:${r.domain}` : null])
      if (k) by.set(k, [...(by.get(k) ?? []), r])
  }
  const seen = new Set<string>()
  for (const [k, group] of by) {
    if (group.length < 2) continue
    const [a, b] = group as [CompanyRow, CompanyRow]
    const key = [a.id, b.id].sort().join(':')
    if (seen.has(key) || separate.get(a.id)?.has(b.id)) continue
    seen.add(key)
    a.flag ??= 'merge'
    b.flag ??= 'merge'
    pairs.push({ a, b, reason: k.startsWith('z:') ? `Zoho has one contact for both` : k.startsWith('n:') ? 'Same name' : 'Same email domain' })
    if (pairs.length >= 50) break
  }
  const clients = rows.filter((r) => r.type === 'client' || r.type === 'not_a_company')
  const suppliers = rows.filter((r) => r.type === 'supplier' || r.type === 'principal' || r.type === 'forwarder')
  const counts = await candidateCounts(jobId, 'company')
  return {
    counts,
    tabs: { clients: clients.length, suppliers: suppliers.length, merge: pairs.length },
    rows: (tab === 'clients' ? clients : tab === 'suppliers' ? suppliers : []).slice(0, PAGE),
    pairs: tab === 'merge' ? pairs : pairs.slice(0, 1),
    notACompany: clients.find((r) => r.type === 'not_a_company') ?? null,
    companies: await opsDb.company.findMany({ where: { mergedIntoId: null, archivedAt: null }, orderBy: { name: 'asc' }, take: 300, select: { id: true, name: true } }),
  }
}

export type EnquiryRow = {
  id: string
  entity: 'enquiry' | 'quotation'
  client: string | null
  ref: string | null
  date: string | null
  lines: number | null
  quotation: string | null
  sources: string[]
  po: boolean
  status: string
  confidence: 'sure' | 'likely' | 'unsure'
  threadId: string | null
  messages: number | null
  enquiryKey: string | null
}

const SRC: Record<string, string> = { gmail_sales: 'Mail', gmail_purchase: 'Mail', legacy_admin: 'Old admin', zoho_books: 'Zoho', uploaded_files: 'File' }

export async function getReviewEnquiries(jobId: string) {
  const [cands, counts, companies] = await Promise.all([
    opsDb.importCandidate.findMany({
      where: { jobId, entity: { in: ['enquiry', 'quotation'] }, status: 'pending' },
      orderBy: [{ confidence: 'asc' }, { id: 'asc' }],
      take: 1000,
      select: { id: true, entity: true, sourceSystem: true, sourceKey: true, payload: true, confidence: true },
    }),
    candidateCounts(jobId, 'enquiry'),
    opsDb.importCandidate.findMany({ where: { jobId, entity: 'company' }, select: { sourceKey: true, payload: true } }),
  ])
  const nameOf = new Map(companies.map((c) => [c.sourceKey, (c.payload as { name?: string }).name ?? null]))
  const quotes = cands.filter((c) => c.entity === 'quotation')
  const rows: EnquiryRow[] = []
  for (const c of cands.filter((x) => x.entity === 'enquiry')) {
    const p = c.payload as { title?: string; clientRef?: string | null; date?: string | null; companyKey?: string | null; indusQ?: string[]; lines?: unknown[]; status: string; poSeen?: boolean; threadId?: string | null; messages?: number }
    const q = quotes.find((x) => (x.payload as { enquiryKey?: string }).enquiryKey === c.sourceKey || (p.indusQ ?? []).includes((x.payload as { number: string }).number))
    const qp = q?.payload as { number?: string; currency?: string | null; total?: string | null } | undefined
    rows.push({
      id: c.id,
      entity: 'enquiry',
      client: (p.companyKey ? nameOf.get(p.companyKey) : null) ?? null,
      ref: p.clientRef ?? null,
      date: p.date ?? null,
      lines: p.lines?.length ?? 0,
      quotation: qp?.number ? `${qp.number}${qp.currency ? ` · ${qp.currency} ${Number(qp.total ?? 0).toLocaleString('en-US')}` : ''}` : (p.indusQ?.[0] ?? null),
      sources: [...new Set([SRC[c.sourceSystem] ?? 'Mail', ...(q ? [SRC[q.sourceSystem] ?? 'Zoho'] : [])])],
      po: !!p.poSeen,
      status: p.status,
      confidence: c.confidence,
      threadId: p.threadId ?? null,
      messages: p.messages ?? null,
      enquiryKey: c.sourceKey,
    })
  }
  const matched = new Set(rows.flatMap((r) => (r.quotation ? [r.quotation.split(' · ')[0]] : [])))
  for (const q of quotes) {
    const p = q.payload as { number: string; currency?: string | null; total?: string | null; date?: string | null; status: string; enquiryKey?: string | null; lines?: unknown[] }
    if (matched.has(p.number)) continue
    const orphan = !p.enquiryKey
    rows.push({
      id: q.id,
      entity: 'quotation',
      client: null,
      ref: null,
      date: p.date ?? null,
      lines: p.lines?.length ?? null,
      quotation: `${p.number}${p.currency ? ` · ${p.currency} ${Number(p.total ?? 0).toLocaleString('en-US')}` : ''}`,
      sources: [SRC[q.sourceSystem] ?? 'Zoho'],
      po: false,
      status: orphan ? 'no_thread' : p.status,
      confidence: q.confidence,
      threadId: null,
      messages: null,
      enquiryKey: p.enquiryKey ?? null,
    })
  }
  const evidence = await numberingEvidence()
  const best = Object.entries(evidence)
    .filter((e): e is [string, NonNullable<(typeof evidence)[string]>] => !!e[1])
    .sort((a, b) => b[1].max - a[1].max)[0]
  const pendingCompanies = await opsDb.importCandidate.count({ where: { jobId, entity: 'company', status: 'pending', confidence: 'sure' } })
  return {
    rows,
    counts,
    sure: rows.filter((r) => r.entity === 'enquiry' && r.confidence === 'sure').length,
    companiesWaiting: pendingCompanies,
    numbering: best ? { max: best[1].max, source: best[0], at: best[1].at } : null,
  }
}

// ── Board 120 · Review price history ────────────────────────────────────────────────────────────────────

export type PriceObs = {
  id: string
  kind: 'supplier' | 'indus'
  printed: string
  currency: string | null
  aed: number | null
  date: string | null
  from: string
  confidence: 'sure' | 'likely' | 'unsure'
  ask: string[]
  readings: Array<{ value: string; reading: string }>
  lookAlikeOf: string | null
}

export async function getReviewPrices(jobId: string, partNorm: string | null) {
  const cands = await opsDb.importCandidate.findMany({
    where: { jobId, entity: 'part', status: 'pending' },
    orderBy: { id: 'asc' },
    take: 5000,
    select: { id: true, payload: true, flags: true, confidence: true },
  })
  const parts = new Map<string, { norm: string; partNumber: string; description: string; obs: PriceObs[] }>()
  for (const c of cands) {
    const p = c.payload as { norm: string; partNumber: string; description?: string; kind: 'supplier' | 'indus'; printed: string; currency?: string | null; aed?: string | null; date?: string | null; from: string }
    const f = (c.flags as { ask?: string[]; readings?: Array<{ value: string; reading: string }>; lookAlikeOf?: string } | null) ?? {}
    const g = parts.get(p.norm) ?? { norm: p.norm, partNumber: p.partNumber, description: p.description ?? '', obs: [] }
    g.obs.push({ id: c.id, kind: p.kind, printed: p.printed, currency: p.currency ?? null, aed: p.aed ? Number(p.aed) : null, date: p.date ?? null, from: p.from, confidence: c.confidence, ask: f.ask ?? [], readings: f.readings ?? [], lookAlikeOf: f.lookAlikeOf ?? null })
    parts.set(p.norm, g)
  }
  const list = [...parts.values()].sort((a, b) => b.obs.length - a.obs.length)
  const selected = list.find((x) => x.norm === partNorm) ?? list.find((x) => x.obs.some((o) => o.ask.length)) ?? list[0] ?? null
  return {
    prices: cands.length,
    partNumbers: list.length,
    sure: cands.filter((c) => c.confidence === 'sure').length,
    parts: list.slice(0, 200).map((x) => ({ norm: x.norm, partNumber: x.partNumber, description: x.description, count: x.obs.length, flagged: x.obs.some((o) => o.ask.length) })),
    selected,
  }
}
