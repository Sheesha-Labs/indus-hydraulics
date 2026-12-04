import 'server-only'
import type { Prisma } from '@indus/ops-db'
import { z } from 'zod'
import { periodStart, type Outcome, type ReportPeriod } from '@indus/ops-core'
import { getSetting } from '../../server/settings/get'
import {
  displayCurrency,
  inReportTx,
  iso,
  maskKey,
  marginsVisible,
  num,
  reportCache,
  toDisplay,
  type DisplayCurrency,
  type ReportViewer,
} from './shared'

/**
 * Board 54 · Win and loss. Two queries: one row per enquiry with a sent quotation that was decided in
 * the period (or is still open and was first sent in it), and the latest quotation's priced lines
 * summed by trade and outcome (win rate and won value by category).
 */

/** Board 54's URL state: the period (default the last 12 months). */
export const winLossParams = z.object({
  period: z.enum(['quarter', '6m', '12m']).catch('12m'),
})

export interface WinLossEnquiry {
  enquiryId: string
  ref: string
  clientId: string | null
  clientName: string | null
  ownerId: string | null
  outcome: Outcome
  lostReason: string | null
  decidedAt: string | null
  firstSentAt: string
  daysToQuote: number | null
  ourTotal: number | null
  winning: number | null
  priceGapPct: number | null
  /** Null when the viewer may not see costs. */
  landed: number | null
  tradeId: string | null
  value: number | null
}

export interface WinLossTrade {
  tradeId: string | null
  tradeName: string | null
  outcome: Outcome
  enquiries: number
  sell: number
}

/** The newest stored insight note for this report, period and scope (compare its hash with the facts'). */
export interface StoredNote {
  id: string
  dataHash: string
  insights: Array<{ text: string; factIds: string[] }>
}

export interface WinLossReport {
  period: ReportPeriod
  /** When the figures were read. */
  generatedAt: string
  scopeKey: string
  note: StoredNote | null
  from: string
  fx: DisplayCurrency
  marginsHidden: boolean
  enquiries: WinLossEnquiry[]
  trades: WinLossTrade[]
}

interface EnquiryRaw {
  note: StoredNote | null
  fx_rate: Prisma.Decimal | null
  fx_date: Date | null
  enquiry_id: string | null
  ref: string | null
  client_id: string | null
  client_name: string | null
  owner_id: string | null
  outcome: string | null
  lost_reason: string | null
  decided_at: Date | null
  first_sent_at: Date | null
  days_to_quote: Prisma.Decimal | null
  our_total_aed: Prisma.Decimal | null
  winning_aed: Prisma.Decimal | null
  price_gap_pct: Prisma.Decimal | null
  landed_aed: Prisma.Decimal | null
  trade_id: string | null
  value_aed: Prisma.Decimal | null
}

interface TradeRaw {
  trade_id: string | null
  trade_name: string | null
  outcome: string
  enquiries: bigint
  sell_aed: Prisma.Decimal | null
}

async function load(period: ReportPeriod, user: ReportViewer, currency: string, now: Date): Promise<WinLossReport> {
  const from = periodStart(period, now)
  const showCosts = marginsVisible(user)
  const scopeKey = maskKey(user)
  const [rows, trades] = await inReportTx(async (tx) => {
    const r = await tx.$queryRaw<EnquiryRaw[]>`
      SELECT fx.note, fx.rate AS fx_rate, fx.rate_date AS fx_date, o.enquiry_id, o.ref, o.client_id, c.name AS client_name,
             o.owner_id, o.outcome, o.lost_reason, o.decided_at, o.first_sent_at, o.days_to_quote,
             o.our_total_aed, o.winning_aed, o.price_gap_pct, o.landed_aed, o.trade_id, o.value_aed
        FROM (SELECT r."rateToAed" AS rate, r."rateDate" AS rate_date,
                     (SELECT json_build_object('id', n.id, 'dataHash', n."dataHash", 'insights', n.insights)
                        FROM ops.report_insight n
                       WHERE n.report = 'winloss' AND n."periodKey" = ${period} AND n."scopeKey" = ${scopeKey}
                       ORDER BY n."createdAt" DESC LIMIT 1) AS note
                FROM (SELECT 1) one
                LEFT JOIN LATERAL (SELECT "rateToAed", "rateDate" FROM ops.fx_rate
                                    WHERE currency = ${currency} AND "rateDate" <= current_date
                                    ORDER BY "rateDate" DESC LIMIT 1) r ON true) fx
        LEFT JOIN ops.report_quotation_outcome o
          ON (o.outcome <> 'open' AND o.decided_at >= ${from} AND o.decided_at <= ${now})
          OR (o.outcome = 'open' AND o.first_sent_at >= ${from})
        LEFT JOIN ops.company c ON c.id = o.client_id`
    const t = await tx.$queryRaw<TradeRaw[]>`
      SELECT l.trade_id, tr.name AS trade_name, l.outcome, count(DISTINCT l.enquiry_id) AS enquiries,
             sum(l.sell_aed) AS sell_aed
        FROM ops.report_outcome_line l
        JOIN ops.report_quotation_outcome o ON o.enquiry_id = l.enquiry_id
        LEFT JOIN ops.trade tr ON tr.id = l.trade_id
       WHERE (o.outcome <> 'open' AND o.decided_at >= ${from} AND o.decided_at <= ${now})
          OR (o.outcome = 'open' AND o.first_sent_at >= ${from})
       GROUP BY l.trade_id, tr.name, l.outcome`
    return [r, t] as const
  })
  const fx = displayCurrency(currency, rows[0]?.fx_rate, rows[0]?.fx_date)
  return {
    period,
    generatedAt: now.toISOString(),
    scopeKey,
    note: rows[0]?.note ?? null,
    from: from.toISOString(),
    fx,
    marginsHidden: !showCosts,
    enquiries: rows.flatMap((x) =>
      x.enquiry_id && x.ref && x.outcome && x.first_sent_at
        ? [
            {
              enquiryId: x.enquiry_id,
              ref: x.ref,
              clientId: x.client_id,
              clientName: x.client_name,
              ownerId: x.owner_id,
              outcome: x.outcome as Outcome,
              lostReason: x.lost_reason,
              decidedAt: iso(x.decided_at),
              firstSentAt: iso(x.first_sent_at)!,
              daysToQuote: num(x.days_to_quote),
              ourTotal: toDisplay(x.our_total_aed, fx),
              winning: toDisplay(x.winning_aed, fx),
              priceGapPct: num(x.price_gap_pct),
              landed: showCosts ? toDisplay(x.landed_aed, fx) : null,
              tradeId: x.trade_id,
              value: toDisplay(x.value_aed, fx),
            },
          ]
        : []
    ),
    trades: trades.map((x) => ({
      tradeId: x.trade_id,
      tradeName: x.trade_name,
      outcome: x.outcome as Outcome,
      enquiries: Number(x.enquiries),
      sell: toDisplay(x.sell_aed, fx) ?? 0,
    })),
  }
}

/** Board 54's data, cached five minutes per (period, role and margin visibility, currency, day). */
export async function getWinLossReport(p: { period: ReportPeriod; user: ReportViewer; now?: Date }): Promise<WinLossReport> {
  const currency = (await getSetting('reports.currency')).code
  const now = p.now ?? new Date()
  const day = now.toISOString().slice(0, 10)
  return reportCache(['ops-report-winloss', p.period, maskKey(p.user), currency, day], () => load(p.period, p.user, currency, now))
}

/** For tests and the export: the same read without the cache. */
export const loadWinLossReport = load
