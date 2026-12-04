import 'server-only'
import { unstable_cache } from 'next/cache'
import type { Prisma } from '@indus/ops-db'
import { periodStart, type PipelineColumn } from '@indus/ops-core'
import { opsTags } from '../../lib/ops-cache-tags'
import { getSetting } from '../../server/settings/get'
import {
  displayCurrency,
  inReportTx,

  maskKey,
  marginsVisible,
  num,
  REPORT_CACHE_SECONDS,
  toDisplay,
  type DisplayCurrency,
  type ReportViewer,
} from './shared'

/**
 * Board 55 · Pipeline and margin. Query 1: the open enquiries (stage, value, probabilities,
 * weighted value, expected PO month). Query 2, only for a viewer who may see margins: sell and
 * gross profit by month for the last 12 months, by trade for the same window, and below-floor
 * approvals this quarter. A masked viewer gets no margin figure at all (absent, not hidden).
 */

export type PipelineOwner = 'all' | 'owner' | 'helper'

export interface PipelineEnquiry {
  enquiryId: string
  ref: string
  stage: string
  column: PipelineColumn
  ownerId: string | null
  value: number
  valueSource: 'quotation' | 'estimate' | 'none'
  stageProbabilityPct: number | null
  quotationProbabilityPct: number | null
  effectiveProbabilityPct: number
  weighted: number
  /** YYYY-MM-01 or null when no expected PO month is set. */
  expectedPoMonth: string | null
  quotedAwaitingPo: boolean
  marginPct: number | null
  grossProfit: number | null
}

export interface MarginMonth {
  /** YYYY-MM-01 */
  month: string
  sell: number
  grossProfit: number
  quotationsSent: number
  belowFloorApprovals: number
}

export interface MarginTrade {
  tradeId: string | null
  tradeName: string | null
  sell: number
  grossProfit: number
}

export interface PipelineReport {
  owner: PipelineOwner
  fx: DisplayCurrency
  marginsHidden: boolean
  enquiries: PipelineEnquiry[]
  /** Null for a masked viewer. */
  margins: { months: MarginMonth[]; trades: MarginTrade[]; belowFloorThisQuarter: number } | null
}

interface EnquiryRaw {
  fx_rate: Prisma.Decimal | null
  fx_date: Date | null
  enquiry_id: string | null
  ref: string | null
  stage: string | null
  pipeline_column: string | null
  owner_id: string | null
  value_aed: Prisma.Decimal | null
  value_source: string | null
  stage_probability_pct: number | null
  quotation_probability_pct: Prisma.Decimal | null
  effective_probability_pct: Prisma.Decimal | null
  weighted_aed: Prisma.Decimal | null
  expected_po_month: Date | null
  quoted_awaiting_po: boolean | null
  margin_pct: Prisma.Decimal | null
  gross_profit_aed: Prisma.Decimal | null
}

interface MarginRaw {
  months: Array<{ month: string; sell: number; gp: number; sent: number; below: number }> | null
  trades: Array<{ trade_id: string | null; trade_name: string | null; sell: number; gp: number }> | null
  below_quarter: number | null
}

const dateKey = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null)

async function load(owner: PipelineOwner, user: ReportViewer, currency: string, now: Date): Promise<PipelineReport> {
  const role = owner === 'all' ? null : owner
  const showMargins = marginsVisible(user)
  const from12 = periodStart('12m', now)
  const fromQuarter = periodStart('quarter', now)
  const [rows, margin] = await inReportTx(async (tx) => {
    const r = await tx.$queryRaw<EnquiryRaw[]>`
      SELECT fx.rate AS fx_rate, fx.rate_date AS fx_date, p.enquiry_id, p.ref, p.stage, p.pipeline_column,
             p.owner_id, p.value_aed, p.value_source, p.stage_probability_pct, p.quotation_probability_pct,
             p.effective_probability_pct, p.weighted_aed, p.expected_po_month, p.quoted_awaiting_po,
             p.margin_pct, p.gross_profit_aed
        FROM (SELECT r."rateToAed" AS rate, r."rateDate" AS rate_date
                FROM (SELECT 1) one
                LEFT JOIN LATERAL (SELECT "rateToAed", "rateDate" FROM ops.fx_rate
                                    WHERE currency = ${currency} AND "rateDate" <= current_date
                                    ORDER BY "rateDate" DESC LIMIT 1) r ON true) fx
        LEFT JOIN (ops.report_pipeline_enquiry p LEFT JOIN ops."user" u ON u.id = p.owner_id)
          ON (${role}::text IS NULL OR u.role::text = ${role}::text)`
    if (!showMargins) return [r, null] as const
    const m = await tx.$queryRaw<MarginRaw[]>`
      WITH lines AS (
        SELECT l.* FROM ops.report_quotation_line_margin l LEFT JOIN ops."user" u ON u.id = l.owner_id
         WHERE l.sent_at >= ${from12} AND (${role}::text IS NULL OR u.role::text = ${role}::text)
      ), months AS (
        SELECT mm.month, sum(mm.sell_aed) AS sell, sum(mm.gp_aed) AS gp, sum(mm.quotations_sent) AS sent,
               sum(mm.below_floor_approvals) AS below
          FROM ops.report_margin_month mm LEFT JOIN ops."user" u ON u.id = mm.owner_id
         WHERE mm.month >= (${from12} AT TIME ZONE 'Asia/Dubai')::date
           AND (${role}::text IS NULL OR u.role::text = ${role}::text)
         GROUP BY mm.month
      )
      SELECT (SELECT json_agg(json_build_object('month', to_char(month, 'YYYY-MM-DD'), 'sell', sell, 'gp', gp,
                                                'sent', sent, 'below', below) ORDER BY month) FROM months) AS months,
             (SELECT json_agg(json_build_object('trade_id', t.trade_id, 'trade_name', tr.name, 'sell', t.sell, 'gp', t.gp))
                FROM (SELECT trade_id, sum(sell_aed) AS sell, sum(gp_aed) AS gp FROM lines GROUP BY trade_id) t
                LEFT JOIN ops.trade tr ON tr.id = t.trade_id) AS trades,
             (SELECT coalesce(sum(below), 0) FROM months
               WHERE month >= (${fromQuarter} AT TIME ZONE 'Asia/Dubai')::date)::int AS below_quarter`
    return [r, m[0] ?? null] as const
  })
  const fx = displayCurrency(currency, rows[0]?.fx_rate, rows[0]?.fx_date)
  const money = (aed: number | null | undefined) => toDisplay(aed ?? 0, fx) ?? 0
  return {
    owner,
    fx,
    marginsHidden: !showMargins,
    enquiries: rows.flatMap((x) =>
      x.enquiry_id && x.ref && x.stage && x.pipeline_column
        ? [
            {
              enquiryId: x.enquiry_id,
              ref: x.ref,
              stage: x.stage,
              column: x.pipeline_column as PipelineColumn,
              ownerId: x.owner_id,
              value: toDisplay(x.value_aed, fx) ?? 0,
              valueSource: (x.value_source ?? 'none') as PipelineEnquiry['valueSource'],
              stageProbabilityPct: x.stage_probability_pct,
              quotationProbabilityPct: num(x.quotation_probability_pct),
              effectiveProbabilityPct: num(x.effective_probability_pct) ?? 0,
              weighted: toDisplay(x.weighted_aed, fx) ?? 0,
              expectedPoMonth: dateKey(x.expected_po_month),
              quotedAwaitingPo: x.quoted_awaiting_po === true,
              marginPct: showMargins ? num(x.margin_pct) : null,
              grossProfit: showMargins ? toDisplay(x.gross_profit_aed, fx) : null,
            },
          ]
        : []
    ),
    margins:
      showMargins && margin
        ? {
            months: (margin.months ?? []).map((m) => ({
              month: m.month,
              sell: money(m.sell),
              grossProfit: money(m.gp),
              quotationsSent: Number(m.sent),
              belowFloorApprovals: Number(m.below),
            })),
            trades: (margin.trades ?? []).map((t) => ({
              tradeId: t.trade_id,
              tradeName: t.trade_name,
              sell: money(t.sell),
              grossProfit: money(t.gp),
            })),
            belowFloorThisQuarter: margin.below_quarter ?? 0,
          }
        : null,
  }
}

/** Board 55's data, cached five minutes per (owner filter, role and margin visibility, currency, day). */
export async function getPipelineReport(p: { owner: PipelineOwner; user: ReportViewer; now?: Date }): Promise<PipelineReport> {
  const currency = (await getSetting('reports.currency')).code
  const now = p.now ?? new Date()
  return unstable_cache(
    () => load(p.owner, p.user, currency, now),
    ['ops-report-pipeline', p.owner, maskKey(p.user), currency, now.toISOString().slice(0, 10)],
    { tags: [opsTags.reports], revalidate: REPORT_CACHE_SECONDS }
  )()
}

/** For tests and the export: the same read without the cache. */
export const loadPipelineReport = load

