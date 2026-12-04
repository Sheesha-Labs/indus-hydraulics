import 'server-only'
import {
  EXPORT_ROW_CAP,
  exportFilename,
  toCsv,
  visibleColumns,
  type CsvColumn,
  type OverdueType,
  type ReportPeriod,
} from '@indus/ops-core'
import type { Prisma } from '@indus/ops-db'
import { inReportTx, marginsVisible, num, type ReportViewer } from './shared'
import { loadPipelineReport, pipelineContext, type PipelineEnquiry, type PipelineOwner } from './pipeline'
import { loadWinLossReport, type WinLossEnquiry } from './winloss'

/**
 * Report exports (S33-T05): the page's rows without pagination, in book currency (AED), capped at 20,000 rows with
 * a closing note. Sensitive columns (margin, landed cost, gross profit) are left out for a viewer who may not see
 * margins. The server action audits every export.
 */
export type ExportRequest =
  | { report: 'overdue'; scope: 'everyone' | 'me'; type?: OverdueType | undefined }
  | { report: 'winloss'; period: ReportPeriod }
  | { report: 'pipeline'; owner: PipelineOwner }

export interface ExportResult {
  filename: string
  csv: string
  rows: number
  masked: boolean
  truncated: boolean
}

interface OverdueExportRow {
  item_type: string
  ref: string | null
  label: string | null
  enquiry_ref: string | null
  value_aed: Prisma.Decimal | null
  value_note: string | null
  due_at: Date | null
  overdue_minutes: number
  waits_on: string
  user_name: string | null
  action_key: string
  margin_pct: Prisma.Decimal | null
}

export const OVERDUE_COLUMNS: CsvColumn<OverdueExportRow>[] = [
  { key: 'type', header: 'Type', value: (r) => r.item_type },
  { key: 'ref', header: 'Reference', value: (r) => r.ref },
  { key: 'label', header: 'Item', value: (r) => r.label },
  { key: 'enquiry', header: 'Enquiry', value: (r) => r.enquiry_ref },
  { key: 'value', header: 'Value AED', value: (r) => num(r.value_aed) },
  { key: 'note', header: 'Value note', value: (r) => r.value_note },
  { key: 'due', header: 'Due at', value: (r) => r.due_at },
  { key: 'overdue', header: 'Overdue minutes', value: (r) => r.overdue_minutes },
  { key: 'waits', header: 'Waits on', value: (r) => (r.waits_on === 'assistant' ? 'Assistant' : r.user_name) },
  { key: 'action', header: 'Action', value: (r) => r.action_key },
  { key: 'margin', header: 'Margin %', value: (r) => num(r.margin_pct), sensitive: true },
]

export const WINLOSS_COLUMNS: CsvColumn<WinLossEnquiry>[] = [
  { key: 'ref', header: 'Enquiry', value: (r) => r.ref },
  { key: 'client', header: 'Client', value: (r) => r.clientName },
  { key: 'outcome', header: 'Outcome', value: (r) => r.outcome },
  { key: 'reason', header: 'Lost reason', value: (r) => r.lostReason },
  { key: 'decided', header: 'Decided at', value: (r) => r.decidedAt },
  { key: 'sent', header: 'First sent at', value: (r) => r.firstSentAt },
  { key: 'days', header: 'Days to quote', value: (r) => r.daysToQuote },
  { key: 'ours', header: 'Our total AED', value: (r) => r.ourTotal },
  { key: 'winning', header: 'Winning price AED', value: (r) => r.winning },
  { key: 'gap', header: 'Price gap %', value: (r) => r.priceGapPct },
  { key: 'landed', header: 'Landed cost AED', value: (r) => r.landed, sensitive: true },
  { key: 'value', header: 'Value AED', value: (r) => r.value },
]

export const PIPELINE_COLUMNS_CSV: CsvColumn<PipelineEnquiry>[] = [
  { key: 'ref', header: 'Enquiry', value: (r) => r.ref },
  { key: 'stage', header: 'Stage', value: (r) => r.stage },
  { key: 'column', header: 'Pipeline column', value: (r) => r.column },
  { key: 'value', header: 'Value AED', value: (r) => r.value },
  { key: 'source', header: 'Value from', value: (r) => r.valueSource },
  { key: 'stagePct', header: 'Stage probability %', value: (r) => r.stageProbabilityPct },
  { key: 'quotePct', header: 'Quotation probability %', value: (r) => r.quotationProbabilityPct },
  { key: 'pct', header: 'Probability used %', value: (r) => r.effectiveProbabilityPct },
  { key: 'weighted', header: 'Weighted AED', value: (r) => r.weighted },
  { key: 'month', header: 'Expected PO month', value: (r) => r.expectedPoMonth },
  { key: 'awaiting', header: 'Quoted, awaiting PO', value: (r) => r.quotedAwaitingPo },
  { key: 'margin', header: 'Margin %', value: (r) => r.marginPct, sensitive: true },
  { key: 'gp', header: 'Gross profit AED', value: (r) => r.grossProfit, sensitive: true },
]

export function finish<R>(
  cols: CsvColumn<R>[],
  rows: R[],
  user: ReportViewer,
  name: string,
  day: string,
  cap = EXPORT_ROW_CAP
): ExportResult {
  const shown = visibleColumns(cols, marginsVisible(user))
  const truncated = rows.length > cap
  const kept = truncated ? rows.slice(0, cap) : rows
  return {
    filename: exportFilename(name.split(':')[0]!, name.split(':')[1] ?? 'all', day),
    csv: toCsv(shown, kept, truncated ? `Truncated at ${cap} rows: narrow the filter for the rest.` : undefined),
    rows: kept.length,
    masked: shown.length < cols.length,
    truncated,
  }
}

export async function exportReport(req: ExportRequest, user: ReportViewer, now = new Date()): Promise<ExportResult> {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(now)
  if (req.report === 'overdue') {
    const me = req.scope === 'me' ? user.id : null
    const type = req.type ?? null
    const rows = await inReportTx((tx) =>
      tx.$queryRaw<OverdueExportRow[]>`
        SELECT o.item_type, o.ref, o.label, e.ref AS enquiry_ref, o.value_aed, o.value_note, o.due_at,
               o.overdue_minutes, o.waits_on, u.name AS user_name, o.action_key, o.margin_pct
          FROM ops.report_overdue_item o
          LEFT JOIN ops.enquiry e ON e.id = o.enquiry_id
          LEFT JOIN ops."user" u ON u.id = o.waits_on_user_id
         WHERE (${me}::uuid IS NULL OR o.waits_on_user_id = ${me}::uuid)
           AND (${type}::text IS NULL OR o.item_type = ${type}::text)
         ORDER BY o.overdue_minutes DESC, o.subject_id DESC
         LIMIT ${EXPORT_ROW_CAP + 1}`
    )
    return finish(OVERDUE_COLUMNS, rows, user, `overdue:${req.scope}`, day)
  }
  if (req.report === 'winloss') {
    const r = await loadWinLossReport(req.period, user, 'AED', now)
    return finish(WINLOSS_COLUMNS, r.enquiries, user, `winloss:${req.period}`, day)
  }
  const c = await pipelineContext()
  const r = await loadPipelineReport(req.owner, user, { ...c, currency: 'AED' }, now)
  return finish(PIPELINE_COLUMNS_CSV, r.enquiries, user, `pipeline:${req.owner}`, day)
}
