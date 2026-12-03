import 'server-only'
import { priceTrendPct, winRateByValue } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'

/**
 * ops.parts.stats.refresh (S29-T01, board 162): one ops.part_stat row per part, so the index is one indexed read.
 * Parts in batches of at most 500, each batch one read of counts, one of the priced observations of the last 12
 * months (ops.part_price_history_v) and one upsert statement; the trend and the win rate are computed in ops-core.
 * The website flag reads the catalogue views by the normalised part number (and the part's catalogue link).
 */
export const PART_STATS_BATCH = 500

interface CountRow {
  partId: string
  asked12m: number
  clients12m: number
  asked6m: number
  clients6m: number
  suppliersQuoted: number
  quotationsCount: number
  wonCount: number
  websiteUrl: string | null
}

interface HistoryRow {
  partId: string
  source: string
  observedOn: Date | null
  companyId: string | null
  unitPrice: Prisma.Decimal
  currency: string | null
  unitPriceAed: Prisma.Decimal | null
  outcome: string | null
  ref: string | null
}

const day = (d: Date) => d.toISOString().slice(0, 10)

/** The next batch of part ids after `cursor` (merged parts are skipped). */
export async function partBatch(cursor: string | null, size = PART_STATS_BATCH): Promise<string[]> {
  const rows = await opsDb.part.findMany({
    where: { mergedIntoId: null, ...(cursor ? { id: { gt: cursor } } : {}) },
    orderBy: { id: 'asc' },
    take: size,
    select: { id: true },
  })
  return rows.map((r) => r.id)
}

/** Refresh the stats of these parts (one batch). Returns the number of rows written. */
export async function refreshPartStats(partIds: string[], now = new Date()): Promise<number> {
  if (!partIds.length) return 0
  const ids = Prisma.join(partIds.map((id) => Prisma.sql`${id}::uuid`))
  const counts = await opsDb.$queryRaw<CountRow[]>(Prisma.sql`
    SELECT p.id AS "partId",
           count(DISTINCT el.id) FILTER (WHERE e."receivedAt" >= now() - interval '12 months')::int AS "asked12m",
           count(DISTINCT e."clientId") FILTER (WHERE e."receivedAt" >= now() - interval '12 months')::int AS "clients12m",
           count(DISTINCT el.id) FILTER (WHERE e."receivedAt" >= now() - interval '6 months')::int AS "asked6m",
           count(DISTINCT e."clientId") FILTER (WHERE e."receivedAt" >= now() - interval '6 months')::int AS "clients6m",
           (SELECT count(DISTINCT h."companyId")::int FROM ops.part_price_history_v h
             WHERE h."partId" = p.id AND h."source" = 'supplier_quote') AS "suppliersQuoted",
           (SELECT count(DISTINCT h."ref")::int FROM ops.part_price_history_v h
             WHERE h."partId" = p.id AND h."source" = 'quotation') AS "quotationsCount",
           (SELECT count(DISTINCT h."ref")::int FROM ops.part_price_history_v h
             WHERE h."partId" = p.id AND h."source" = 'quotation' AND h."outcome" = 'won') AS "wonCount",
           coalesce(
             (SELECT cp."url" FROM ops.catalogue_product_v cp WHERE cp."id" = p."catalogueProductId" LIMIT 1),
             (SELECT cp."url" FROM ops.catalogue_variant_v cv
                JOIN ops.catalogue_product_v cp ON cp."id" = cv."productId"
               WHERE cv."partNumberNorm" = p."partNoNorm" LIMIT 1),
             (SELECT cp."url" FROM ops.catalogue_product_v cp WHERE cp."mpnNorm" = p."partNoNorm" LIMIT 1)
           ) AS "websiteUrl"
      FROM ops.part p
      LEFT JOIN ops.enquiry_line el ON el."partId" = p.id
      LEFT JOIN ops.enquiry e ON e.id = el."enquiryId"
     WHERE p.id IN (${ids})
     GROUP BY p.id`)
  const history = await opsDb.$queryRaw<HistoryRow[]>(Prisma.sql`
    SELECT h."partId", h."source", h."observedOn", h."companyId", h."unitPrice", h."currency",
           h."unitPriceAed", h."outcome", h."ref"
      FROM ops.part_price_history_v h
     WHERE h."partId" IN (${ids})
     ORDER BY h."observedOn" DESC NULLS LAST`)
  const today = day(now)
  const yearAgo = now.getTime() - 365 * 86_400_000
  const rows = counts.map((c) => {
    const mine = history.filter((h) => h.partId === c.partId)
    const lastSupplier = mine.find((h) => h.source === 'supplier_quote') ?? null
    const lastIndus = mine.find((h) => h.source === 'quotation') ?? null
    const quotations = new Map<string, { valueAed: number; outcome: 'won' | 'lost' | null }>()
    for (const h of mine.filter((x) => x.source === 'quotation' && x.ref)) {
      const q = quotations.get(h.ref!) ?? { valueAed: 0, outcome: null }
      q.valueAed += Number(h.unitPriceAed ?? 0)
      q.outcome = h.outcome === 'won' || h.outcome === 'lost' ? h.outcome : q.outcome
      quotations.set(h.ref!, q)
    }
    const trend = priceTrendPct(
      mine
        .filter(
          (h) =>
            h.source === 'supplier_quote' &&
            h.observedOn &&
            h.unitPriceAed != null &&
            h.observedOn.getTime() >= yearAgo
        )
        .map((h) => ({ on: day(h.observedOn!), unitPriceAed: Number(h.unitPriceAed) })),
      today
    )
    return {
      partId: c.partId,
      asked12m: c.asked12m,
      clients12m: c.clients12m,
      asked6m: c.asked6m,
      clients6m: c.clients6m,
      suppliersQuoted: c.suppliersQuoted,
      lastSupplierPrice: lastSupplier?.unitPrice.toFixed(4) ?? null,
      lastSupplierCurrency: lastSupplier?.currency ?? null,
      lastSupplierPriceAed: lastSupplier?.unitPriceAed?.toFixed(4) ?? null,
      lastSupplierAt: lastSupplier?.observedOn ? day(lastSupplier.observedOn) : null,
      lastSupplierCompanyId: lastSupplier?.companyId ?? null,
      lastIndusPrice: lastIndus?.unitPrice.toFixed(4) ?? null,
      lastIndusCurrency: lastIndus?.currency ?? null,
      lastIndusAt: lastIndus?.observedOn ? day(lastIndus.observedOn) : null,
      quotationsCount: c.quotationsCount,
      wonCount: c.wonCount,
      winRateByValuePct: winRateByValue([...quotations.values()]),
      priceTrendPct: trend,
      onWebsite: !!c.websiteUrl,
      websiteUrl: c.websiteUrl,
    }
  })
  const json = JSON.stringify(rows)
  await opsDb.$transaction([
    opsDb.$executeRaw`
      INSERT INTO ops.part_stat AS s ("partId", "asked12m", "clients12m", "asked6m", "clients6m",
             "suppliersQuoted", "lastSupplierPrice", "lastSupplierCurrency", "lastSupplierPriceAed",
             "lastSupplierAt", "lastSupplierCompanyId", "lastIndusPrice", "lastIndusCurrency", "lastIndusAt",
             "quotationsCount", "wonCount", "winRateByValuePct", "priceTrendPct", "onWebsite", "websiteUrl",
             "refreshedAt")
      SELECT r."partId", r."asked12m", r."clients12m", r."asked6m", r."clients6m", r."suppliersQuoted",
             r."lastSupplierPrice", r."lastSupplierCurrency", r."lastSupplierPriceAed", r."lastSupplierAt",
             r."lastSupplierCompanyId", r."lastIndusPrice", r."lastIndusCurrency", r."lastIndusAt",
             r."quotationsCount", r."wonCount", r."winRateByValuePct", r."priceTrendPct", r."onWebsite",
             r."websiteUrl", now()
        FROM jsonb_to_recordset(${json}::jsonb) AS r(
             "partId" uuid, "asked12m" int, "clients12m" int, "asked6m" int, "clients6m" int,
             "suppliersQuoted" int, "lastSupplierPrice" numeric, "lastSupplierCurrency" char(3),
             "lastSupplierPriceAed" numeric, "lastSupplierAt" date, "lastSupplierCompanyId" uuid,
             "lastIndusPrice" numeric, "lastIndusCurrency" char(3), "lastIndusAt" date,
             "quotationsCount" int, "wonCount" int, "winRateByValuePct" numeric, "priceTrendPct" numeric,
             "onWebsite" boolean, "websiteUrl" text)
      ON CONFLICT ("partId") DO UPDATE SET
             "asked12m" = EXCLUDED."asked12m", "clients12m" = EXCLUDED."clients12m",
             "asked6m" = EXCLUDED."asked6m", "clients6m" = EXCLUDED."clients6m",
             "suppliersQuoted" = EXCLUDED."suppliersQuoted",
             "lastSupplierPrice" = EXCLUDED."lastSupplierPrice",
             "lastSupplierCurrency" = EXCLUDED."lastSupplierCurrency",
             "lastSupplierPriceAed" = EXCLUDED."lastSupplierPriceAed",
             "lastSupplierAt" = EXCLUDED."lastSupplierAt",
             "lastSupplierCompanyId" = EXCLUDED."lastSupplierCompanyId",
             "lastIndusPrice" = EXCLUDED."lastIndusPrice", "lastIndusCurrency" = EXCLUDED."lastIndusCurrency",
             "lastIndusAt" = EXCLUDED."lastIndusAt", "quotationsCount" = EXCLUDED."quotationsCount",
             "wonCount" = EXCLUDED."wonCount", "winRateByValuePct" = EXCLUDED."winRateByValuePct",
             "priceTrendPct" = EXCLUDED."priceTrendPct", "onWebsite" = EXCLUDED."onWebsite",
             "websiteUrl" = EXCLUDED."websiteUrl", "refreshedAt" = now()`,
    opsDb.$executeRaw`
      UPDATE ops.part p SET "timesAsked12m" = r."asked12m", "clientsAsked12m" = r."clients12m"
        FROM jsonb_to_recordset(${json}::jsonb) AS r("partId" uuid, "asked12m" int, "clients12m" int)
       WHERE p.id = r."partId"
         AND (p."timesAsked12m" IS DISTINCT FROM r."asked12m" OR p."clientsAsked12m" IS DISTINCT FROM r."clients12m")`,
  ])
  return rows.length
}
