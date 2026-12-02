import 'server-only'
import type { LastPrice, MarginHistoryRow, PricePoint } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'

/**
 * Krishan's price history for Pricing (S17-T02, boards 154 and 155): quotation lines that left the building
 * (sent, viewed, evaluating, won or lost; made in Ops or imported from history). Internal only: margins and other
 * clients' prices never reach client output or a Helper without margins.
 */
const LEFT = {
  in: ['sent', 'viewed', 'evaluating', 'won', 'lost'],
} satisfies Prisma.EnumQuotationStatusFilter

const outcomeOf = (s: string): 'won' | 'lost' | 'open' =>
  s === 'won' ? 'won' : s === 'lost' ? 'lost' : 'open'
const day = (d: Date | null) => (d ?? new Date(0)).toISOString().slice(0, 10)

/** Margin by client, trade and line value (AED) over the last `sinceMonths`. */
export async function marginHistory(
  tradeIds: readonly string[],
  sinceMonths = 24,
  now = new Date()
): Promise<MarginHistoryRow[]> {
  if (!tradeIds.length) return []
  const since = new Date(now)
  since.setUTCMonth(since.getUTCMonth() - sinceMonths)
  const rows = await opsDb.quotationLine.findMany({
    where: {
      status: 'priced',
      marginPct: { not: null },
      amount: { not: null },
      quotation: { status: LEFT, sentAt: { gte: since } },
      enquiryLine: { tradeGroup: { tradeId: { in: [...tradeIds] } } },
    },
    select: {
      marginPct: true,
      amount: true,
      quotation: { select: { status: true, clientId: true, fxRateToAed: true, sentAt: true } },
      enquiryLine: { select: { tradeGroup: { select: { tradeId: true } } } },
    },
    take: 2_000,
    orderBy: { quotation: { sentAt: 'desc' } },
  })
  return rows.map((r) => ({
    marginPct: r.marginPct!.toDecimalPlaces(4).toString(),
    won: r.quotation.status === 'won',
    clientId: r.quotation.clientId,
    tradeId: r.enquiryLine?.tradeGroup?.tradeId ?? null,
    valueAed: r
      .amount!.mul(r.quotation.fxRateToAed ?? 1)
      .toDecimalPlaces(4)
      .toString(),
    date: day(r.quotation.sentAt),
  }))
}

/** Every earlier unit price for these parts: to this client, and (internal only) to other clients. */
export async function priceHistory(
  clientId: string | null,
  partIds: readonly string[],
  excludeQuotationId: string | null
): Promise<{ sameClient: PricePoint[]; otherClients: PricePoint[] }> {
  if (!partIds.length) return { sameClient: [], otherClients: [] }
  const rows = await opsDb.quotationLine.findMany({
    where: {
      status: 'priced',
      rate: { not: null },
      enquiryLine: { partId: { in: [...partIds] } },
      quotation: {
        status: LEFT,
        ...(excludeQuotationId ? { id: { not: excludeQuotationId } } : {}),
      },
    },
    select: {
      rate: true,
      enquiryLine: { select: { partId: true } },
      quotation: {
        select: { number: true, currency: true, status: true, clientId: true, sentAt: true },
      },
    },
    take: 1_000,
    orderBy: { quotation: { sentAt: 'desc' } },
  })
  const sameClient: PricePoint[] = []
  const otherClients: PricePoint[] = []
  for (const r of rows) {
    const p: PricePoint = {
      partKey: r.enquiryLine!.partId!,
      unitPrice: r.rate!.toDecimalPlaces(4).toString(),
      currency: r.quotation.currency,
      date: day(r.quotation.sentAt),
      ref: r.quotation.number,
      outcome: outcomeOf(r.quotation.status),
    }
    if (clientId && r.quotation.clientId === clientId) sameClient.push(p)
    else otherClients.push(p)
  }
  return { sameClient, otherClients }
}

/** The latest price of each part to this client, for "Last price +3.7%" and the suggestion flag. */
export function lastPrices(sameClient: readonly PricePoint[]): Map<string, LastPrice> {
  const out = new Map<string, LastPrice>()
  for (const p of [...sameClient].sort((a, b) => (a.date < b.date ? 1 : -1))) {
    if (out.has(p.partKey)) continue
    out.set(p.partKey, {
      unitPrice: p.unitPrice,
      currency: p.currency,
      date: p.date,
      outcome: p.outcome ?? 'open',
      ref: p.ref,
    })
  }
  return out
}
