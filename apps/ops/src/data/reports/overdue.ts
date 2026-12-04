import 'server-only'
import { unstable_cache } from 'next/cache'
import type { Prisma } from '@indus/ops-db'
import { OVERDUE_TYPES, type OverdueType } from '@indus/ops-core'
import { opsTags } from '../../lib/ops-cache-tags'
import { getSetting } from '../../server/settings/get'
import { PAGE_SIZE } from '../pagination'
import {
  displayCurrency,
  inReportTx,
  iso,
  maskKey,
  marginsVisible,
  num,
  REPORT_CACHE_SECONDS,
  toDisplay,
  type DisplayCurrency,
  type ReportViewer,
} from './shared'

/**
 * Board 53 · Overdue work. Two queries over ops.report_overdue_item: every overdue item in scope
 * (small: the KPIs, heatmap and ageing are computed from it) and one keyset page of the table,
 * sorted by how long overdue, longest first.
 */

export type OverdueScope = 'everyone' | 'me'

/** One overdue item, as the KPIs, heatmap and ageing need it. */
export interface OverdueSummaryItem {
  itemType: OverdueType
  waitsOn: 'owner' | 'helper' | 'assistant'
  waitsOnUserId: string | null
  overdueMinutes: number
  valueAed: number | null
  value: number | null
  dueAt: string | null
  createdAt: string | null
  ref: string | null
}

/** One table row. */
export interface OverdueRow {
  key: string
  itemType: OverdueType
  subjectType: string
  subjectId: string
  ref: string | null
  label: string | null
  enquiryId: string | null
  enquiryRef: string | null
  value: number | null
  valueNote: string | null
  dueAt: string | null
  overdueMinutes: number
  waitsOn: 'owner' | 'helper' | 'assistant'
  waitsOnUserId: string | null
  waitsOnName: string | null
  waitsOnInitials: string | null
  actionKey: string
  /** Null when the viewer may not see margins. */
  marginPct: number | null
}

export interface OverdueReport {
  scope: OverdueScope
  fx: DisplayCurrency
  marginsHidden: boolean
  items: OverdueSummaryItem[]
  rows: OverdueRow[]
  nextCursor: string | null
}

interface Params {
  scope: OverdueScope
  type?: OverdueType | undefined
  cursor?: string | undefined
}

type Cursor = { m: number; id: string }

export function encodeOverdueCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c)).toString('base64url')
}

export function decodeOverdueCursor(raw: string | undefined): Cursor | null {
  if (!raw) return null
  try {
    const c = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<Cursor>
    if (typeof c.m !== 'number' || !Number.isFinite(c.m)) return null
    if (typeof c.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(c.id)) return null
    return { m: c.m, id: c.id }
  } catch {
    return null
  }
}

const isType = (t: string): t is OverdueType => (OVERDUE_TYPES as readonly string[]).includes(t)

interface SummaryRaw {
  fx_rate: Prisma.Decimal | null
  fx_date: Date | null
  item_type: string | null
  waits_on: string | null
  waits_on_user_id: string | null
  overdue_minutes: number | null
  value_aed: Prisma.Decimal | null
  due_at: Date | null
  created_at: Date | null
  ref: string | null
}

interface RowRaw {
  item_type: string
  subject_type: string
  subject_id: string
  ref: string | null
  label: string | null
  enquiry_id: string | null
  enquiry_ref: string | null
  value_aed: Prisma.Decimal | null
  value_note: string | null
  due_at: Date | null
  overdue_minutes: number
  waits_on: string
  waits_on_user_id: string | null
  user_name: string | null
  user_initials: string | null
  action_key: string
  margin_pct: Prisma.Decimal | null
}

async function load(p: Params, user: ReportViewer, currency: string): Promise<OverdueReport> {
  const me = p.scope === 'me' ? user.id : null
  const type = p.type ?? null
  const cursor = decodeOverdueCursor(p.cursor)
  const showMargins = marginsVisible(user)

  const [summary, page] = await inReportTx(async (tx) => {
    // Query 1: every item in scope, with the display rate (one row of nulls when nothing is overdue).
    const s = await tx.$queryRaw<SummaryRaw[]>`
      SELECT fx.rate AS fx_rate, fx.rate_date AS fx_date, o.item_type, o.waits_on, o.waits_on_user_id,
             o.overdue_minutes, o.value_aed, o.due_at, o.created_at, o.ref
        FROM (SELECT r."rateToAed" AS rate, r."rateDate" AS rate_date
                FROM (SELECT 1) one
                LEFT JOIN LATERAL (SELECT "rateToAed", "rateDate" FROM ops.fx_rate
                                    WHERE currency = ${currency} AND "rateDate" <= current_date
                                    ORDER BY "rateDate" DESC LIMIT 1) r ON true) fx
        LEFT JOIN ops.report_overdue_item o
          ON (${me}::uuid IS NULL OR o.waits_on_user_id = ${me}::uuid)`
    // Query 2: one page of the table, longest overdue first, keyset on (overdue_minutes, subject_id).
    const r = await tx.$queryRaw<RowRaw[]>`
      SELECT o.item_type, o.subject_type, o.subject_id, o.ref, o.label, o.enquiry_id, e.ref AS enquiry_ref,
             o.value_aed, o.value_note, o.due_at, o.overdue_minutes, o.waits_on, o.waits_on_user_id,
             u.name AS user_name, u.initials AS user_initials, o.action_key, o.margin_pct
        FROM ops.report_overdue_item o
        LEFT JOIN ops.enquiry e ON e.id = o.enquiry_id
        LEFT JOIN ops."user" u ON u.id = o.waits_on_user_id
       WHERE (${me}::uuid IS NULL OR o.waits_on_user_id = ${me}::uuid)
         AND (${type}::text IS NULL OR o.item_type = ${type}::text)
         AND (${cursor?.m ?? null}::int IS NULL
              OR (o.overdue_minutes, o.subject_id) < (${cursor?.m ?? null}::int, ${cursor?.id ?? null}::uuid))
       ORDER BY o.overdue_minutes DESC, o.subject_id DESC
       LIMIT ${PAGE_SIZE + 1}`
    return [s, r] as const
  })

  const fx = displayCurrency(currency, summary[0]?.fx_rate, summary[0]?.fx_date)
  const items: OverdueSummaryItem[] = summary.flatMap((x) =>
    x.item_type && isType(x.item_type)
      ? [
          {
            itemType: x.item_type,
            waitsOn: x.waits_on as OverdueSummaryItem['waitsOn'],
            waitsOnUserId: x.waits_on_user_id,
            overdueMinutes: x.overdue_minutes ?? 0,
            valueAed: num(x.value_aed),
            value: toDisplay(x.value_aed, fx),
            dueAt: iso(x.due_at),
            createdAt: iso(x.created_at),
            ref: x.ref,
          },
        ]
      : []
  )
  const more = page.length > PAGE_SIZE
  const rows: OverdueRow[] = page.slice(0, PAGE_SIZE).flatMap((x) =>
    isType(x.item_type)
      ? [
          {
            key: `${x.item_type}:${x.subject_id}`,
            itemType: x.item_type,
            subjectType: x.subject_type,
            subjectId: x.subject_id,
            ref: x.ref,
            label: x.label,
            enquiryId: x.enquiry_id,
            enquiryRef: x.enquiry_ref,
            value: toDisplay(x.value_aed, fx),
            valueNote: x.value_note,
            dueAt: iso(x.due_at),
            overdueMinutes: x.overdue_minutes,
            waitsOn: x.waits_on as OverdueRow['waitsOn'],
            waitsOnUserId: x.waits_on_user_id,
            waitsOnName: x.user_name,
            waitsOnInitials: x.user_initials,
            actionKey: x.action_key,
            marginPct: showMargins ? num(x.margin_pct) : null,
          },
        ]
      : []
  )
  const last = rows[rows.length - 1]
  return {
    scope: p.scope,
    fx,
    marginsHidden: !showMargins,
    items,
    rows,
    nextCursor: more && last ? encodeOverdueCursor({ m: last.overdueMinutes, id: last.subjectId }) : null,
  }
}

/** Board 53's data, cached five minutes per (scope, filter, page, role and margin visibility). */
export async function getOverdueReport(p: Params & { user: ReportViewer }): Promise<OverdueReport> {
  const { currency } = await getSetting('reports.currency').then((v) => ({ currency: v.code }))
  const params: Params = { scope: p.scope, type: p.type, cursor: p.cursor }
  const who = p.scope === 'me' ? p.user.id : 'all'
  return unstable_cache(
    () => load(params, p.user, currency),
    ['ops-report-overdue', who, maskKey(p.user), currency, p.type ?? '', p.cursor ?? ''],
    { tags: [opsTags.reports], revalidate: REPORT_CACHE_SECONDS }
  )()
}

/** For tests and the export: the same read without the cache. */
export const loadOverdueReport = load
