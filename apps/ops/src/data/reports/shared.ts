import 'server-only'
import { unstable_cache } from 'next/cache'
import { opsDb, type Prisma } from '@indus/ops-db'
import { opsTags } from '../../lib/ops-cache-tags'
import { can, type OpsUser } from '../../lib/access-core'

/**
 * Shared plumbing for the report reads (S33, boards 53–55). Each report issues at most two queries
 * (ADR-04) inside one transaction with a 5 s statement budget, reads the views in
 * 202612040505_ops_s33_report_views.sql, converts AED book values to the display currency
 * (`reports.currency`) at the latest stored rate, and masks margin and cost fields server-side.
 *
 * Raw SQL: the reports aggregate over views (GROUP BY, FILTER, json_agg) which Prisma's view
 * models cannot express; every query is a parameterised tagged template (CLAUDE.md §5.3).
 */

/** What the report reads need about the viewer: role and the margin toggle. */
export type ReportViewer = Pick<
  OpsUser,
  'id' | 'role' | 'canSeeMargins' | 'canSendSupplierMail' | 'canEditChaserRules'
>

/** May this viewer see margins, landed cost and gross profit? */
export function marginsVisible(user: ReportViewer): boolean {
  return can(user, 'see_margins')
}

/** Book values are AED; reports show them in this currency at this rate (AED per unit). */
export interface DisplayCurrency {
  currency: string
  /** AED per one unit of `currency`; 1 for AED. */
  rateToAed: number
  /** The stored rate's date (YYYY-MM-DD), null for AED or when no rate is stored. */
  rateDate: string | null
}

/** The display currency from a query's fx columns; AED when the wanted rate is missing. */
export function displayCurrency(
  wanted: string,
  rate: Prisma.Decimal | number | null | undefined,
  rateDate: Date | string | null | undefined
): DisplayCurrency {
  if (wanted === 'AED') return { currency: 'AED', rateToAed: 1, rateDate: null }
  const r = rate == null ? NaN : Number(rate)
  if (!Number.isFinite(r) || r <= 0) return { currency: 'AED', rateToAed: 1, rateDate: null }
  const d = rateDate instanceof Date ? rateDate.toISOString().slice(0, 10) : (rateDate ?? null)
  return { currency: wanted, rateToAed: r, rateDate: d }
}

/** AED → display currency, rounded to 2 decimals; null stays null. */
export function toDisplay(aed: Prisma.Decimal | number | null | undefined, fx: DisplayCurrency): number | null {
  if (aed == null) return null
  const n = Number(aed)
  if (!Number.isFinite(n)) return null
  return Math.round((n / fx.rateToAed) * 100) / 100
}

/** A nullable numeric from a raw row as a number. */
export function num(v: Prisma.Decimal | number | bigint | null | undefined): number | null {
  if (v == null) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** An instant from a raw row as an ISO string (cache-safe). */
export function iso(v: Date | string | null | undefined): string | null {
  if (v == null) return null
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString()
}

/** Run the report's queries in one transaction under the 5 s statement budget. */
export async function inReportTx<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return opsDb.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL statement_timeout = '5s'`
    return fn(tx)
  })
}

/** Cache key part for who is asking: role and margin visibility, never the person. */
export function maskKey(user: ReportViewer): string {
  return `${user.role}:${marginsVisible(user) ? 'margins' : 'masked'}`
}

/** Seconds the report reads stay cached (tag `ops:reports`). */
export const REPORT_CACHE_SECONDS = 300

/**
 * Cache a report read for REPORT_CACHE_SECONDS under the `ops:reports` tag (purged by report settings changes).
 * Production only: in development and tests every request reads the views, so a new record shows at once.
 */
export function reportCache<T>(key: readonly string[], fn: () => Promise<T>): Promise<T> {
  if (process.env.NODE_ENV !== 'production') return fn()
  return unstable_cache(fn, [...key], { tags: [opsTags.reports], revalidate: REPORT_CACHE_SECONDS })()
}

/** Whether a report's Zoho-sourced figures are behind (S33-T05). */
export interface ReportFreshness {
  stale: boolean
  /** The Zoho cursor time the figures are from; null when Zoho is not syncing. */
  at: string | null
}

/**
 * Stale when Zoho syncs (a cursor exists), the older invoices/payments cursor is more than `staleMinutes` old, and
 * it is desk hours now (a quiet weekend sync is not news).
 */
export function reportFreshness(i: {
  zohoAt: Date | string | null
  deskNow: boolean
  staleMinutes: number
  now: Date
}): ReportFreshness {
  if (!i.zohoAt) return { stale: false, at: null }
  const at = new Date(i.zohoAt)
  return {
    stale: i.deskNow && i.now.getTime() - at.getTime() > i.staleMinutes * 60_000,
    at: at.toISOString(),
  }
}
