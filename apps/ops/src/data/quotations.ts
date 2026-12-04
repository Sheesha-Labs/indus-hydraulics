import 'server-only'
import {
  CLIENT_STATUS_LABEL,
  pipelineSummary,
  probabilityFor,
  probabilitySource,
  type ClientStatusKey,
  type PipelineSummary,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { z } from 'zod'
import { latestSnapshot } from '../server/pricing/inputs'
import { getSetting } from '../server/settings/get'
import { fmtDay } from './enquiry-cockpit'
import { decodeCursor, keysetOrderBy, keysetWhere, PAGE_SIZE, takePage } from './pagination'

/**
 * Board 160 · Quotations (S23-T04, T1): every quotation by decision view, newest first, a keyset page of 50, the URL
 * the state (Zod). Awaiting decision and Drafts hold only quotations made in Operations; imported ones appear in
 * Won, Lost, Superseded and under the Imported filter, so they never inflate the pipeline. Two statements: the page,
 * and one group-by that gives both the view counts and the weighted summary.
 *
 * (decision) The plan's SQL view `ops.quotation_list_v` is not needed: the counts and the summary come from one
 * Prisma group-by, the latest follow-up is the quotation's own next touch and client status.
 */
export const QUOTATION_VIEWS = ['awaiting', 'drafts', 'won', 'lost', 'superseded'] as const
export type QuotationView = (typeof QUOTATION_VIEWS)[number]

const STATUSES: Record<QuotationView, readonly string[]> = {
  awaiting: ['sent', 'viewed', 'evaluating'],
  drafts: ['draft', 'awaiting_approval', 'approved'],
  won: ['won'],
  lost: ['lost'],
  superseded: ['superseded'],
}
const OPS_ONLY: readonly QuotationView[] = ['awaiting', 'drafts']

export const quotationListParams = z.object({
  view: z.enum(QUOTATION_VIEWS).catch('awaiting'),
  imported: z
    .enum(['1'])
    .optional()
    .catch(undefined),
  cursor: z.string().max(400).optional().catch(undefined),
})
export type QuotationListParams = z.infer<typeof quotationListParams>

export type QuotationRow = {
  id: string
  number: string
  href: string
  client: string
  enquiryRef: string
  value: string
  sent: string
  status: string
  clientStatus: string | null
  nextTouch: string
  probability: number | null
  probabilitySource: 'logged' | 'status' | 'on_send'
  imported: boolean
}

const whereFor = (p: QuotationListParams): Prisma.QuotationWhereInput => ({
  status: { in: [...STATUSES[p.view]] as never },
  ...(p.imported ? { origin: { not: 'ops' } } : OPS_ONLY.includes(p.view) ? { origin: 'ops' } : {}),
})

export async function listQuotations(p: QuotationListParams): Promise<{
  rows: QuotationRow[]
  nextCursor: string | null
  counts: Record<QuotationView, number>
  summary: PipelineSummary
}> {
  const cursor = decodeCursor(p.cursor ?? null, 'createdAt', 'date')
  const [rows, grouped, probability, fx] = await Promise.all([
    opsDb.quotation.findMany({
      where: { ...whereFor(p), ...keysetWhere('createdAt', 'desc', cursor) },
      orderBy: keysetOrderBy('createdAt', 'desc'),
      take: PAGE_SIZE + 1,
      select: {
        id: true,
        number: true,
        revision: true,
        kind: true,
        status: true,
        currency: true,
        total: true,
        sentAt: true,
        clientStatus: true,
        probabilityPct: true,
        nextTouchAt: true,
        origin: true,
        createdAt: true,
        client: { select: { name: true } },
        enquiry: { select: { ref: true } },
      },
    }),
    opsDb.quotation.groupBy({
      by: ['status', 'origin', 'currency', 'clientStatus', 'probabilityPct'],
      _sum: { total: true },
      _count: { _all: true },
    }),
    getSetting('pipeline.probability').catch(() => ({ onSend: 20, byClientStatus: {} })),
    latestSnapshot().catch(() => ({ rates: {} as Record<string, string> })),
  ])
  const table = (probability.byClientStatus ?? {}) as Record<string, number>
  const counts = Object.fromEntries(
    QUOTATION_VIEWS.map((v) => [
      v,
      grouped
        .filter(
          (g) =>
            STATUSES[v].includes(g.status) &&
            (p.imported ? g.origin !== 'ops' : !OPS_ONLY.includes(v) || g.origin === 'ops')
        )
        .reduce((n, g) => n + g._count._all, 0),
    ])
  ) as Record<QuotationView, number>
  const summary = pipelineSummary(
    grouped
      .filter((g) => STATUSES.awaiting.includes(g.status) && g.origin === 'ops')
      .map((g) => ({
        currency: g.currency,
        total: Number(g._sum.total ?? 0),
        clientStatus: g.clientStatus,
        probabilityPct: g.probabilityPct,
      })),
    fx.rates,
    { onSend: probability.onSend, byClientStatus: table }
  )
  const page = takePage(rows, 'createdAt', (r) => r.createdAt)
  return {
    counts,
    summary,
    nextCursor: page.nextCursor,
    rows: page.rows.map((q) => {
      const decided = ['won', 'lost', 'superseded', 'cancelled'].includes(q.status)
      return {
        id: q.id,
        number: q.number ?? (q.kind === 'revision' ? `R${q.revision} · draft` : 'Draft'),
        href:
          q.kind === 'revision' && q.revision > 1
            ? `/enquiries/${q.enquiry.ref}/quotation/R${q.revision}`
            : `/enquiries/${q.enquiry.ref}/quotation`,
        client: q.client?.name ?? '—',
        enquiryRef: q.enquiry.ref,
        value: `${q.currency} ${Number(q.total).toLocaleString('en-US', { maximumFractionDigits: 0 })}`,
        sent: q.sentAt ? fmtDay(q.sentAt) : '—',
        status: q.status,
        clientStatus: q.clientStatus
          ? (CLIENT_STATUS_LABEL[q.clientStatus as ClientStatusKey] ?? q.clientStatus)
          : null,
        nextTouch: q.nextTouchAt && !decided ? fmtDay(q.nextTouchAt) : '—',
        probability: decided
          ? null
          : (probabilityFor(q.clientStatus, table, q.probabilityPct) ?? probability.onSend),
        probabilitySource: probabilitySource(q.clientStatus, q.probabilityPct, table),
        imported: q.origin !== 'ops',
      }
    }),
  }
}

/** Every row of the view (no page), for Export: the same columns, the probability's source spelled out. */
export async function exportQuotationsCsv(p: QuotationListParams): Promise<string> {
  const all: QuotationRow[] = []
  let cursor: string | undefined
  for (let i = 0; i < 40; i += 1) {
    const page = await listQuotations({ ...p, ...(cursor ? { cursor } : {}) })
    all.push(...page.rows)
    if (!page.nextCursor) break
    cursor = page.nextCursor
  }
  const esc = (s: string | number | null) => {
    const v = s === null ? '' : String(s)
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
  }
  const head = ['Quotation', 'Client', 'Enquiry', 'Value', 'Sent', 'Client status', 'Next touch', 'Probability %', 'Probability from']
  const lines = all.map((r) =>
    [r.number, r.client, r.enquiryRef, r.value, r.sent, r.clientStatus, r.nextTouch, r.probability, r.probabilitySource]
      .map(esc)
      .join(',')
  )
  return [head.join(','), ...lines].join('\n')
}

/** `/quotations/Q26941-R2` → its enquiry's quotation (or the revision's page). */
export async function quotationHref(number: string): Promise<string | null> {
  const q = await opsDb.quotation.findUnique({
    where: { number },
    select: { kind: true, revision: true, enquiry: { select: { ref: true } } },
  })
  if (!q) return null
  return q.kind === 'revision' && q.revision > 1
    ? `/enquiries/${q.enquiry.ref}/quotation/R${q.revision}`
    : `/enquiries/${q.enquiry.ref}/quotation`
}
