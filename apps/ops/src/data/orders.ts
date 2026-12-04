import 'server-only'
import { ORDER_STAGE_WORD, type OrderStage } from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { z } from 'zod'
import { fmtDay } from './enquiry-cockpit'
import { decodeCursor, keysetOrderBy, keysetWhere, PAGE_SIZE, takePage } from './pagination'

/**
 * Board 202 columns · Orders (S22-T06, T1): orders by stage group, newest first, a keyset page of 50; the URL is
 * the state (Zod). Margins come from the order's estimate snapshot (or its quotation) and are null for a viewer
 * without canSeeMargins. Two statements: the page and the group counts.
 */
export const ORDER_VIEWS = ['open', 'advance', 'production', 'shipping', 'delivered', 'invoiced', 'closed'] as const
export type OrderView = (typeof ORDER_VIEWS)[number]

const VIEW_STAGES: Record<OrderView, readonly OrderStage[]> = {
  open: ['confirmed', 'advance', 'production', 'inspection', 'freight', 'shipped', 'delivered', 'invoiced'],
  advance: ['confirmed', 'advance'],
  production: ['production', 'inspection'],
  shipping: ['freight', 'shipped'],
  delivered: ['delivered'],
  invoiced: ['invoiced', 'paid'],
  closed: ['closed', 'cancelled'],
}

export const orderListParams = z.object({
  view: z.enum(ORDER_VIEWS).catch('open'),
  /** S24-T06: SO ref, client PO or client name. */
  q: z.string().trim().max(80).optional().catch(undefined),
  cursor: z.string().max(400).optional().catch(undefined),
})

/** The next step a person takes at each stage, in words (S24–S26 make them buttons on the tabs). */
const NEXT_STEP: Record<OrderStage, string> = {
  confirmed: 'Review order documents',
  advance: 'Collect the advance',
  production: 'Chase supplier readiness',
  inspection: 'Inspect the goods',
  freight: 'Book freight',
  shipped: 'Track the shipment',
  delivered: 'Invoice the client',
  invoiced: 'Collect payment',
  paid: 'Close the order',
  closed: '—',
  cancelled: '—',
}

export type OrderRow = {
  id: string
  ref: string
  client: string
  clientHref: string
  enquiryRef: string
  value: string
  stage: OrderStage
  stageWord: string
  delivery: string
  late: boolean
  nextStep: string
  margin: string | null
  clientPo: string
  /** Not required · Not requested · Requested 4 Dec · Part-paid 40% · Received 9 Dec */
  advance: string
  advanceTone: 'n' | 'warn' | 'ok' | 'acc'
}

export async function listOrders(
  params: z.infer<typeof orderListParams>,
  canSeeMargins: boolean,
  now: Date = new Date()
): Promise<{ rows: OrderRow[]; nextCursor: string | null; counts: Record<OrderView, number> }> {
  const cursor = decodeCursor(params.cursor ?? null, 'createdAt', 'date')
  const q = params.q?.trim()
  const where: Prisma.OrderWhereInput = {
    stage: { in: [...VIEW_STAGES[params.view]] },
    ...(q
      ? {
          OR: [
            { ref: { contains: q, mode: 'insensitive' } },
            { clientPoNumber: { contains: q, mode: 'insensitive' } },
            { client: { name: { contains: q, mode: 'insensitive' } } },
          ],
        }
      : {}),
    ...keysetWhere('createdAt', 'desc', cursor),
  }
  const [rows, grouped] = await Promise.all([
    opsDb.order.findMany({
      where,
      orderBy: keysetOrderBy('createdAt', 'desc'),
      take: PAGE_SIZE + 1,
      select: {
        id: true,
        ref: true,
        stage: true,
        currency: true,
        orderValue: true,
        requiredDeliveryDate: true,
        createdAt: true,
        estimateAed: true,
        client: { select: { id: true, name: true } },
        enquiry: { select: { ref: true } },
        quotation: { select: { marginPct: true } },
        clientPoNumber: true,
        advanceAmount: true,
        advanceReceivedAt: true,
        clientInvoices: {
          where: { kind: 'proforma_advance', status: { not: 'void' } },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { issuedAt: true, total: true, amountPaid: true },
        },
      },
    }),
    opsDb.order.groupBy({ by: ['stage'], _count: { _all: true } }),
  ])
  const page = takePage(rows, 'createdAt', (r) => r.createdAt)
  const byStage = new Map(grouped.map((g) => [g.stage, g._count._all]))
  const counts = Object.fromEntries(
    ORDER_VIEWS.map((v) => [v, VIEW_STAGES[v].reduce((n, s) => n + (byStage.get(s) ?? 0), 0)])
  ) as Record<OrderView, number>
  return {
    counts,
    nextCursor: page.nextCursor,
    rows: page.rows.map((o) => {
      const est = (o.estimateAed ?? null) as { marginPct?: number | string } | null
      const margin = est?.marginPct ?? (o.quotation?.marginPct != null ? Number(o.quotation.marginPct) : null)
      const late = !!o.requiredDeliveryDate && o.requiredDeliveryDate < now && !['delivered', 'invoiced', 'paid', 'closed', 'cancelled'].includes(o.stage)
      return {
        id: o.id,
        ref: o.ref,
        client: o.client.name,
        clientHref: `/clients/${o.client.id}`,
        enquiryRef: o.enquiry.ref,
        value: `${o.currency} ${Number(o.orderValue).toLocaleString('en-US', { maximumFractionDigits: 0 })}`,
        stage: o.stage,
        stageWord: ORDER_STAGE_WORD[o.stage],
        delivery: o.requiredDeliveryDate ? fmtDay(o.requiredDeliveryDate) : '—',
        late,
        nextStep: NEXT_STEP[o.stage],
        margin: canSeeMargins && margin != null ? `${Number(margin).toFixed(1)}%` : null,
        clientPo: o.clientPoNumber,
        ...advanceOf(o),
      }
    }),
  }
}

/** The orders list's Advance column (board 202). */
function advanceOf(o: {
  advanceAmount: Prisma.Decimal | null
  advanceReceivedAt: Date | null
  clientInvoices: Array<{ issuedAt: Date | null; total: Prisma.Decimal; amountPaid: Prisma.Decimal }>
}): { advance: string; advanceTone: 'n' | 'warn' | 'ok' | 'acc' } {
  if (!o.advanceAmount || Number(o.advanceAmount) <= 0) return { advance: 'Not required', advanceTone: 'n' }
  if (o.advanceReceivedAt) return { advance: `Received ${fmtDay(o.advanceReceivedAt)}`, advanceTone: 'ok' }
  const pi = o.clientInvoices[0]
  if (!pi?.issuedAt) return { advance: 'Not requested', advanceTone: 'warn' }
  const paid = Number(pi.amountPaid)
  if (paid > 0)
    return {
      advance: `Part-paid ${Math.floor((paid / Number(pi.total)) * 100)}%`,
      advanceTone: 'acc',
    }
  return { advance: `Requested ${fmtDay(pi.issuedAt)}`, advanceTone: 'warn' }
}
