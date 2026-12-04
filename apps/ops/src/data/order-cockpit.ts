import 'server-only'
import { resolveHeaderState, type RecordHeaderState } from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { cache } from 'react'
import { fmtDay } from './enquiry-cockpit'

/**
 * The order cockpit read (S22-T06, T2 kind order, C11): the orders/[ref] layout and every tab call it; React cache()
 * makes it one read per request (two statements). The header goes through the shared resolver; the rail carries the
 * order value, the advance, the client delivery date and the margin (masked for a Helper without canSeeMargins, here
 * in the mapper). The CTA exists only when a real action does for the stage: none in S22 (S24 adds "Review order
 * documents" for a confirmed order), never a disabled placeholder.
 */
export type OrderCockpit = {
  id: string
  ref: string
  stage: string
  enquiryId: string
  enquiryRef: string
  header: RecordHeaderState
  rail: {
    currency: string
    orderValue: string
    orderValueAed: string | null
    advance: { pct: string | null; amount: string | null; status: string }
    delivery: { date: string | null; daysLeft: number | null }
    /** Null when the viewer may not see margins. */
    marginPct: string | null
    lines: number
  }
  pending: number
}

const money = (ccy: string, v: Prisma.Decimal | number) =>
  `${ccy} ${Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`

function daysBetween(from: Date, to: Date): number {
  return Math.round((Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) - Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) / 86_400_000)
}

export const getOrderCockpit = cache(
  async (ref: string, canSeeMargins: boolean, now: Date = new Date()): Promise<OrderCockpit | null> => {
    const o = await opsDb.order.findUnique({
      where: { ref },
      select: {
        id: true,
        ref: true,
        stage: true,
        currency: true,
        orderValue: true,
        advancePct: true,
        advanceAmount: true,
        advanceReceivedAt: true,
        requiredDeliveryDate: true,
        incoterm: true,
        deliveryPoint: true,
        clientPoNumber: true,
        clientPoDate: true,
        estimateAed: true,
        enquiry: { select: { id: true, ref: true, title: true } },
        client: { select: { id: true, name: true } },
        quotation: { select: { number: true, marginPct: true, fxRateToAed: true } },
        _count: { select: { lines: true } },
      },
    })
    if (!o) return null
    const counts = await opsDb.$queryRaw<Array<{ pending: number; done: string | null }>>(Prisma.sql`
      SELECT (SELECT count(*)::int FROM ops.assistant_action a
               WHERE a."subjectType" = 'order' AND a."subjectId" = ${o.id}::uuid
                 AND a.state IN ('proposed', 'later') AND a.surface = 'review') AS pending,
             (SELECT a.headline FROM ops.assistant_action a
               WHERE a."subjectType" = 'order' AND a."subjectId" = ${o.id}::uuid AND a.state = 'done'
               ORDER BY coalesce(a."decidedAt", a."updatedAt") DESC LIMIT 1) AS done`)
    const pending = counts[0]?.pending ?? 0
    const days = o.requiredDeliveryDate ? daysBetween(now, o.requiredDeliveryDate) : null
    const delivery = o.requiredDeliveryDate
      ? `${fmtDay(o.requiredDeliveryDate)}${o.incoterm ? ` · ${o.incoterm}` : ''}${o.deliveryPoint ? ` ${o.deliveryPoint}` : ''}${days !== null ? ` · ${days >= 0 ? `${days} days left` : `${-days} days late`}` : ''}`
      : 'Not set'
    const header = resolveHeaderState({
      kind: 'order',
      ref: o.ref,
      enquiryRef: o.enquiry.ref,
      clientName: o.client.name,
      clientHref: `/clients/${o.client.id}`,
      title: o.enquiry.title,
      meta: [
        { label: 'Client', value: o.client.name },
        {
          label: 'Client PO',
          value: `${o.clientPoNumber}${o.clientPoDate ? ` · ${fmtDay(o.clientPoDate)}` : ''}`,
        },
        { label: 'Quotation', value: o.quotation?.number ?? '—' },
        { label: 'Client delivery', value: delivery, ...(days !== null && days < 0 ? { tone: 'bad' as const } : {}) },
      ],
      stage: o.stage,
      cta: null,
      ...(counts[0]?.done ? { did: counts[0].done } : {}),
      needCount: pending,
      threadHref: `/mail/clients?record=${encodeURIComponent(o.enquiry.ref)}`,
    })
    const fx = o.quotation?.fxRateToAed ? Number(o.quotation.fxRateToAed) : o.currency === 'AED' ? 1 : null
    const estimate = (o.estimateAed ?? null) as { marginPct?: number | string } | null
    const margin = estimate?.marginPct ?? (o.quotation?.marginPct != null ? Number(o.quotation.marginPct) : null)
    return {
      id: o.id,
      ref: o.ref,
      stage: o.stage,
      enquiryId: o.enquiry.id,
      enquiryRef: o.enquiry.ref,
      header,
      rail: {
        currency: o.currency,
        orderValue: money(o.currency, o.orderValue),
        orderValueAed: fx && o.currency !== 'AED' ? money('AED', Number(o.orderValue) * fx) : null,
        advance: {
          pct: o.advancePct != null ? `${Number(o.advancePct)}%` : null,
          amount: o.advanceAmount != null ? money(o.currency, o.advanceAmount) : null,
          status: o.advancePct == null || Number(o.advancePct) === 0 ? 'No advance' : o.advanceReceivedAt ? `Received ${fmtDay(o.advanceReceivedAt)}` : 'Not requested',
        },
        delivery: { date: o.requiredDeliveryDate ? fmtDay(o.requiredDeliveryDate) : null, daysLeft: days },
        marginPct: canSeeMargins && margin != null ? `${Number(margin).toFixed(1)}%` : null,
        lines: o._count.lines,
      },
      pending,
    }
  }
)
