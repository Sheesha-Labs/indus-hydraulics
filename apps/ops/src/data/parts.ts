import 'server-only'
import { partNoNorm } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { z } from 'zod'
import { getSettings } from '../server/settings/get'

/**
 * Board 162 · Parts (S29-T01). Search-first and tolerant of spaces, dashes, case and suffixes: one statement ranks
 * exact matches (part number or alias, normalised) first, then prefixes (6316C3 surfaces 6316-2RS-C3 as its own
 * part), then trigram neighbours, then the description's full text; joined to ops.part_stat so each row carries its
 * aggregates. Without a query the list is ordered by asks in 12 months. Keyset pages of 50; merged parts never
 * appear. The saved views' counts are one grouped query: two reads per request.
 */
export const PART_VIEWS = [
  'all',
  'asked_often_not_on_website',
  'asked_often_never_won',
  'price_rising',
] as const
export type PartView = (typeof PART_VIEWS)[number]
export const PART_VIEW_WORD: Record<PartView, string> = {
  all: 'All',
  asked_often_not_on_website: 'Asked often, not on website',
  asked_often_never_won: 'Asked often, never won',
  price_rising: 'Price rising',
}

export const partsParams = z.object({
  q: z.string().trim().max(80).optional().catch(undefined),
  view: z.enum(PART_VIEWS).optional().catch(undefined),
  cursor: z.string().max(200).optional().catch(undefined),
})
export type PartsParams = z.infer<typeof partsParams>

export interface PartRow {
  id: string
  partNo: string
  brand: string
  description: string | null
  tier: number
  asked12m: number
  clients12m: number
  suppliersQuoted: number
  lastSupplier: { price: string; currency: string; supplier: string | null; on: string } | null
  lastIndus: { price: string; currency: string; on: string } | null
  winRatePct: string | null
  onWebsite: boolean
  websiteUrl: string | null
  firstAsk: boolean
}

export interface PartsPage {
  rows: PartRow[]
  nextCursor: string | null
  counts: Record<PartView, number>
  total: number
  suggestions: string[]
}

const PAGE = 50
const FUZZY = 0.6

function viewFilter(view: PartView, s: { minAsks: number; minClients: number }) {
  switch (view) {
    case 'asked_often_not_on_website':
      return Prisma.sql`AND coalesce(s."onWebsite", false) = false AND coalesce(s."asked6m", 0) >= ${s.minAsks} AND coalesce(s."clients6m", 0) >= ${s.minClients}`
    case 'asked_often_never_won':
      return Prisma.sql`AND coalesce(s."wonCount", 0) = 0 AND coalesce(s."quotationsCount", 0) >= 3`
    case 'price_rising':
      return Prisma.sql`AND s."priceTrendPct" > 0`
    default:
      return Prisma.empty
  }
}

type Raw = {
  id: string
  partNo: string
  brand: string
  description: string | null
  tier: number
  score: number
  asked12m: number | null
  clients12m: number | null
  suppliersQuoted: number | null
  lastSupplierPrice: Prisma.Decimal | null
  lastSupplierCurrency: string | null
  lastSupplierAt: Date | null
  supplierName: string | null
  lastIndusPrice: Prisma.Decimal | null
  lastIndusCurrency: string | null
  lastIndusAt: Date | null
  winRateByValuePct: Prisma.Decimal | null
  onWebsite: boolean | null
  websiteUrl: string | null
}

export async function searchParts(p: PartsParams): Promise<PartsPage> {
  const [settings] = await getSettings(['parts.catalogue_suggest'] as const)
  const view = p.view ?? 'all'
  const filter = viewFilter(view, settings)
  const q = p.q?.trim() ?? ''
  const norm = partNoNorm(q)
  const [tierC, scoreC, idC] = p.cursor?.split('~') ?? []
  const cursorOk = !!idC && /^[0-9a-f-]{36}$/.test(idC)
  const select = Prisma.sql`
    SELECT p.id, p."partNo", p.brand, p.description, b.tier, b.score,
           s."asked12m", s."clients12m", s."suppliersQuoted", s."lastSupplierPrice", s."lastSupplierCurrency",
           s."lastSupplierAt", c.name AS "supplierName", s."lastIndusPrice", s."lastIndusCurrency", s."lastIndusAt",
           s."winRateByValuePct", s."onWebsite", s."websiteUrl"`
  const joins = Prisma.sql`
      JOIN ops.part p ON p.id = b.id
      LEFT JOIN ops.part_stat s ON s."partId" = p.id
      LEFT JOIN ops.company c ON c.id = s."lastSupplierCompanyId"
     WHERE p."mergedIntoId" IS NULL AND p."archivedAt" IS NULL ${filter}`
  const rows: Raw[] = q
    ? await opsDb.$queryRaw<Raw[]>(Prisma.sql`
        WITH hits AS (
          SELECT p.id, 0 AS tier, 1::real AS score FROM ops.part p WHERE ${norm} <> '' AND p."partNoNorm" = ${norm}
          UNION ALL
          SELECT a."partId", 0, 1::real FROM ops.part_alias a WHERE ${norm} <> '' AND a.norm = ${norm}
          UNION ALL
          SELECT p.id, 1, 0.9::real FROM ops.part p
           WHERE ${norm} <> '' AND p."partNoNorm" LIKE ${`${norm}%`} AND p."partNoNorm" <> ${norm}
          UNION ALL
          SELECT p.id, 2, ops.trgm_similarity(p."partNoNorm", ${norm}) FROM ops.part p
           WHERE length(${norm}) >= 3 AND ops.trgm_similarity(p."partNoNorm", ${norm}) > ${FUZZY}
          UNION ALL
          SELECT p.id, 3, ts_rank(p."searchTsv", websearch_to_tsquery('english', ${q}))::real FROM ops.part p
           WHERE p."searchTsv" @@ websearch_to_tsquery('english', ${q})
        ), b AS (SELECT id, min(tier) AS tier, max(score) AS score FROM hits GROUP BY id)
        ${select}
          FROM b ${joins}
           ${cursorOk ? Prisma.sql`AND (b.tier, -b.score, p.id) > (${Number(tierC)}, ${-Number(scoreC)}::real, ${idC}::uuid)` : Prisma.empty}
         ORDER BY b.tier, b.score DESC, p.id
         LIMIT ${PAGE + 1}`)
    : await opsDb.$queryRaw<Raw[]>(Prisma.sql`
        WITH b AS (SELECT p.id, 0 AS tier, coalesce(s."asked12m", 0)::real AS score
                     FROM ops.part p LEFT JOIN ops.part_stat s ON s."partId" = p.id)
        ${select}
          FROM b ${joins}
           ${cursorOk ? Prisma.sql`AND (-b.score, p.id) > (${-Number(scoreC)}::real, ${idC}::uuid)` : Prisma.empty}
         ORDER BY b.score DESC, p.id
         LIMIT ${PAGE + 1}`)
  const [counts] = await opsDb.$queryRaw<
    Array<{ all: number; gap: number; neverWon: number; rising: number }>
  >`
    SELECT count(*)::int AS "all",
           count(*) FILTER (WHERE coalesce(s."onWebsite", false) = false AND coalesce(s."asked6m", 0) >= ${settings.minAsks}
                             AND coalesce(s."clients6m", 0) >= ${settings.minClients})::int AS gap,
           count(*) FILTER (WHERE coalesce(s."wonCount", 0) = 0 AND coalesce(s."quotationsCount", 0) >= 3)::int AS "neverWon",
           count(*) FILTER (WHERE s."priceTrendPct" > 0)::int AS rising
      FROM ops.part p LEFT JOIN ops.part_stat s ON s."partId" = p.id
     WHERE p."mergedIntoId" IS NULL AND p."archivedAt" IS NULL`
  const page = rows.slice(0, PAGE)
  const last = rows.length > PAGE ? page[page.length - 1]! : null
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '')
  return {
    rows: page.map((r) => ({
      id: r.id,
      partNo: r.partNo,
      brand: r.brand,
      description: r.description,
      tier: r.tier,
      asked12m: r.asked12m ?? 0,
      clients12m: r.clients12m ?? 0,
      suppliersQuoted: r.suppliersQuoted ?? 0,
      lastSupplier:
        r.lastSupplierPrice && r.lastSupplierCurrency
          ? {
              price: r.lastSupplierPrice.toFixed(2),
              currency: r.lastSupplierCurrency,
              supplier: r.supplierName?.split(/\s+/)[0] ?? null,
              on: day(r.lastSupplierAt),
            }
          : null,
      lastIndus:
        r.lastIndusPrice && r.lastIndusCurrency
          ? { price: r.lastIndusPrice.toFixed(2), currency: r.lastIndusCurrency, on: day(r.lastIndusAt) }
          : null,
      winRatePct: r.winRateByValuePct?.toFixed(0) ?? null,
      onWebsite: !!r.onWebsite,
      websiteUrl: r.websiteUrl,
      firstAsk: (r.asked12m ?? 0) === 1,
    })),
    nextCursor: last ? `${last.tier}~${last.score}~${last.id}` : null,
    counts: {
      all: counts?.all ?? 0,
      asked_often_not_on_website: counts?.gap ?? 0,
      asked_often_never_won: counts?.neverWon ?? 0,
      price_rising: counts?.rising ?? 0,
    },
    total: counts?.all ?? 0,
    suggestions: [],
  }
}

/** "Did you mean": the nearest part numbers when nothing matched (trigram over the whole table, top 3). */
export async function partSuggestions(q: string): Promise<string[]> {
  const norm = partNoNorm(q)
  if (norm.length < 3) return []
  const rows = await opsDb.$queryRaw<Array<{ partNo: string }>>`
    SELECT p."partNo" FROM ops.part p
     WHERE p."mergedIntoId" IS NULL AND ops.trgm_similarity(p."partNoNorm", ${norm}) > 0.3
     ORDER BY ops.trgm_similarity(p."partNoNorm", ${norm}) DESC LIMIT 3`
  return rows.map((r) => r.partNo)
}

/** CSV of the current view (no margins: the index carries none). */
export function partsCsv(rows: PartRow[]): string {
  const esc = (v: string | number | null) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const head = [
    'Part',
    'Brand',
    'Description',
    'Asked 12 mo',
    'Clients',
    'Suppliers',
    'Last supplier price',
    'Currency',
    'Last supplier date',
    'Last Indus price',
    'Indus currency',
    'Win %',
    'On website',
  ]
  return [
    head.join(','),
    ...rows.map((r) =>
      [
        r.partNo,
        r.brand,
        r.description,
        r.asked12m,
        r.clients12m,
        r.suppliersQuoted,
        r.lastSupplier?.price ?? null,
        r.lastSupplier?.currency ?? null,
        r.lastSupplier?.on ?? null,
        r.lastIndus?.price ?? null,
        r.lastIndus?.currency ?? null,
        r.winRatePct,
        r.onWebsite ? 'yes' : 'no',
      ]
        .map(esc)
        .join(',')
    ),
  ].join('\n')
}
