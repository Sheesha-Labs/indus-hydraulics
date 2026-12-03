import 'server-only'
import {
  bestSuppliers,
  observationAed,
  toChartSeries,
  typicalMargin,
  type BestSupplier,
  type ChartSeries,
  type PriceObservation,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import type { OpsUser } from '../lib/access-core'
import { getSettings } from '../server/settings/get'

/**
 * Board 163 · Part page (S29-T02). Two reads: the part with its aliases, stats, decided equivalents, notes and who
 * asked; then its priced observations (ops.part_price_history_v, newest first, 200 at most) with the company names.
 * A merged part returns its survivor's id so the page redirects. Margins leave this mapper only for the Owner or a
 * Helper allowed to see them (never filtered in the component).
 */
type Viewer = Pick<OpsUser, 'role' | 'canSeeMargins'>

export interface PartPage {
  id: string
  partNo: string
  brand: string
  description: string | null
  trade: string | null
  aliases: string[]
  notes: string[]
  updatedAt: string
  equivalents: Array<{ id: string; partNo: string; relation: string }>
  website: { url: string | null; asked12m: number }
  supplierQuotes: Array<{
    on: string | null
    supplier: string
    price: string
    currency: string | null
    fx: string | null
    fxDate: string | null
    aed: string | null
    lead: string | null
    ref: string | null
    enquiryId: string
  }>
  quotations: Array<{
    on: string | null
    client: string
    price: string
    currency: string | null
    marginPct: string | null
    outcome: string | null
    ref: string | null
  }>
  asked: Array<{ on: string; client: string; enquiryRef: string; qty: string }>
  chart: { aed: ChartSeries[]; usd: ChartSeries[]; dropped: number }
  best: BestSupplier[]
  margin: { medianPct: number | null; count: number; won: number } | null
}

type HistoryRaw = {
  source: 'supplier_quote' | 'quotation'
  observedOn: Date | null
  companyId: string | null
  companyName: string | null
  unitPrice: Prisma.Decimal
  currency: string | null
  fxAedPerUnit: Prisma.Decimal | null
  fxRateDate: Date | null
  ref: string | null
  enquiryId: string
  leadText: string | null
  marginPct: Prisma.Decimal | null
  outcome: string | null
  replyRatePct: Prisma.Decimal | null
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)
const short = (name: string | null) => name?.split(/\s+/)[0] ?? '—'

export async function getPartPage(
  partId: string,
  viewer: Viewer
): Promise<PartPage | { mergedInto: string } | null> {
  const masked = viewer.role !== 'owner' && !viewer.canSeeMargins
  const p = await opsDb.part.findUnique({
    where: { id: partId },
    select: {
      id: true,
      partNo: true,
      brand: true,
      description: true,
      notes: true,
      updatedAt: true,
      mergedIntoId: true,
      trade: { select: { name: true } },
      aliases: { select: { text: true }, take: 20 },
      stat: { select: { asked12m: true, websiteUrl: true } },
      equivalencesA: {
        where: { status: 'accepted' },
        select: { relation: true, partB: { select: { id: true, partNo: true } } },
      },
      equivalencesB: {
        where: { status: 'accepted' },
        select: { relation: true, partA: { select: { id: true, partNo: true } } },
      },
      lines: {
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          qty: true,
          enquiry: {
            select: { ref: true, receivedAt: true, client: { select: { name: true } } },
          },
        },
      },
    },
  })
  if (!p) return null
  if (p.mergedIntoId) return { mergedInto: p.mergedIntoId }
  const [history, [fx]] = await Promise.all([
    opsDb.$queryRaw<HistoryRaw[]>(Prisma.sql`
      SELECT h."source", h."observedOn", h."companyId", c.name AS "companyName", h."unitPrice", h."currency",
             h."fxAedPerUnit", h."fxRateDate", h."ref", h."enquiryId", h."leadText", h."marginPct", h."outcome",
             sp."replyRatePct"
        FROM ops.part_price_history_v h
        LEFT JOIN ops.company c ON c.id = h."companyId"
        LEFT JOIN ops.supplier_profile sp ON sp."companyId" = h."companyId"
       WHERE h."partId" = ${partId}::uuid
       ORDER BY h."observedOn" DESC NULLS LAST
       LIMIT 200`),
    getSettings(['fx.sanity'] as const),
  ])
  const obs: PriceObservation[] = history.map((h) => ({
    source: h.source,
    on: day(h.observedOn),
    label: short(h.companyName),
    companyId: h.companyId,
    unitPrice: h.unitPrice.toFixed(4),
    currency: h.currency,
    fxAedPerUnit: h.fxAedPerUnit?.toFixed(10) ?? null,
    leadText: h.leadText,
    marginPct: h.marginPct?.toFixed(4) ?? null,
    outcome: h.outcome,
  }))
  const peg = String(fx.usdPeg)
  const aed = toChartSeries(obs, 'AED', peg)
  const replies: Record<string, number> = {}
  for (const h of history) if (h.companyId && h.replyRatePct) replies[h.companyId] = Number(h.replyRatePct)
  return {
    id: p.id,
    partNo: p.partNo,
    brand: p.brand,
    description: p.description,
    trade: p.trade?.name ?? null,
    aliases: p.aliases.map((a) => a.text),
    notes: (p.notes ?? '').split('\n').filter((l) => l.trim()),
    updatedAt: p.updatedAt.toISOString(),
    equivalents: [
      ...p.equivalencesA.map((e) => ({ ...e.partB, relation: e.relation })),
      ...p.equivalencesB.map((e) => ({ ...e.partA, relation: e.relation })),
    ],
    website: { url: p.stat?.websiteUrl ?? null, asked12m: p.stat?.asked12m ?? 0 },
    supplierQuotes: history
      .filter((h) => h.source === 'supplier_quote')
      .map((h, i) => ({
        on: day(h.observedOn),
        supplier: h.companyName ?? '—',
        price: h.unitPrice.toFixed(2),
        currency: h.currency,
        fx: h.fxAedPerUnit?.toFixed(4) ?? null,
        fxDate: day(h.fxRateDate),
        aed: observationAed(obs.filter((o) => o.source === 'supplier_quote')[i]!),
        lead: h.leadText,
        ref: h.ref,
        enquiryId: h.enquiryId,
      })),
    quotations: history
      .filter((h) => h.source === 'quotation')
      .map((h) => ({
        on: day(h.observedOn),
        client: h.companyName ?? '—',
        price: h.unitPrice.toFixed(2),
        currency: h.currency,
        marginPct: masked ? null : (h.marginPct?.toFixed(1) ?? null),
        outcome: h.outcome,
        ref: h.ref,
      })),
    asked: p.lines.map((l) => ({
      on: l.enquiry.receivedAt.toISOString().slice(0, 10),
      client: l.enquiry.client?.name ?? '—',
      enquiryRef: l.enquiry.ref,
      qty: l.qty.toFixed(0),
    })),
    chart: { aed: aed.series, usd: toChartSeries(obs, 'USD', peg).series, dropped: aed.dropped },
    best: bestSuppliers(obs, replies),
    margin: masked ? null : typicalMargin(obs),
  }
}
