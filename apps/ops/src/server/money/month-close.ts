import 'server-only'
import {
  computeOrderProfit,
  monthChecks,
  monthProgress,
  monthSummary,
  type CostKind,
  type MonthCheck,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { getSettings } from '../settings/get'

/**
 * Board 206 · month close (S27-T06). The month's checklist and summary are computed from the mirrored data and stored
 * on month_close (recomputed on every visit while the month is open). A closed month is read-only.
 *
 * The month pack (month-pack.ts) goes to the accountant first; then the Owner closes the month. Export evidence is
 * checked per zero-rated invoice issued in the month (every row provided or not applicable).
 */
const range = (period: string) => {
  const from = new Date(`${period}-01T00:00:00Z`)
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1))
  return { from, to }
}

export interface MonthCloseView {
  period: string
  status: string
  checks: MonthCheck[]
  progress: { done: number; total: number }
  summary: ReturnType<typeof monthSummary>
  packSentAt: string | null
  accountantSet: boolean
}

export async function computeMonthClose(period: string): Promise<MonthCloseView> {
  const { from, to } = range(period)
  const existing = await opsDb.monthClose.findUnique({ where: { period } })
  if (existing?.status === 'closed')
    return {
      period,
      status: 'closed',
      checks: existing.checks as unknown as MonthCheck[],
      progress: monthProgress(existing.checks as unknown as MonthCheck[]),
      summary: existing.summary as unknown as ReturnType<typeof monthSummary>,
      packSentAt: existing.packSentAt?.toISOString() ?? null,
      accountantSet: true,
    }
  const [invoices, payments, delivered, openMatches, [money], evidence] = await Promise.all([
    opsDb.clientInvoice.findMany({
      where: {
        kind: { in: ['tax_invoice', 'credit_note'] },
        issuedAt: { gte: from, lt: to },
        status: { not: 'void' },
      },
      select: { number: true, zohoInvoiceId: true },
    }),
    opsDb.paymentReceived.findMany({
      where: { receivedAt: { gte: from, lt: to } },
      select: { id: true, status: true },
    }),
    opsDb.order.findMany({
      where: { shipments: { some: { deliveredAt: { gte: from, lt: to } } } },
      select: {
        ref: true,
        currency: true,
        orderValue: true,
        estimateAed: true,
        costs: { select: { kind: true, actualAed: true } },
        supplierPos: {
          where: { status: { not: 'cancelled' } },
          select: { number: true, supplier: { select: { name: true } } },
        },
        freightQuotes: { where: { bookedAt: { not: null } }, select: { forwarderRef: true } },
      },
    }),
    opsDb.orderMatchIssue.count({ where: { status: { in: ['open', 'in_query'] } } }),
    getSettings(['money'] as const),
    opsDb.clientInvoice.findMany({
      where: {
        kind: 'tax_invoice',
        vatTreatment: 'zero_rated',
        issuedAt: { gte: from, lt: to },
        status: { not: 'void' },
      },
      select: {
        order: { select: { ref: true } },
        exportEvidence: { select: { status: true } },
      },
    }),
  ])
  const rates = new Map<string, Prisma.Decimal>()
  for (const c of new Set(delivered.map((o) => o.currency).filter((c) => c !== 'AED'))) {
    const r = await opsDb.fxRate.findFirst({
      where: { currency: c, rateDate: { lt: to } },
      orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
      select: { rateToAed: true },
    })
    if (r) rates.set(c, r.rateToAed)
  }
  const checks = monthChecks({
    invoicesIssued: invoices.map((v) => ({
      number: v.number ?? '(draft)',
      pushed: !!v.zohoInvoiceId,
    })),
    paymentsReceived: payments.map((p) => ({ id: p.id, allocated: p.status !== 'unallocated' })),
    supplierPosDelivered: delivered.flatMap((o) =>
      o.supplierPos.map((p) => ({
        supplier: p.supplier.name,
        poNumber: p.number ?? 'PO',
        orderRef: o.ref,
        billBooked: o.costs.some((c) => c.kind === 'supplier' && c.actualAed !== null),
      }))
    ),
    freightBooked: delivered.flatMap((o) =>
      o.freightQuotes.map((q) => ({
        orderRef: o.ref,
        forwarderRef: q.forwarderRef,
        costBooked: o.costs.some((c) => c.kind === 'freight' && c.actualAed !== null),
      }))
    ),
    exportEvidence: evidence.map((e) => ({
      orderRef: e.order.ref,
      complete:
        e.exportEvidence.length > 0 &&
        e.exportEvidence.every((x) => x.status === 'provided' || x.status === 'not_applicable'),
    })),
    openMatchIssues: openMatches,
  })
  const summary = monthSummary(
    delivered.flatMap((o) => {
      const rev =
        o.currency === 'AED'
          ? o.orderValue
          : rates.has(o.currency)
            ? o.orderValue.mul(rates.get(o.currency)!)
            : null
      if (!rev) return []
      const est = (o.estimateAed ?? {}) as Record<string, string | number | undefined>
      const estimate: Partial<Record<CostKind, string>> = {}
      for (const [k, kind] of Object.entries({
        supplier: 'supplier',
        freight: 'freight',
        duty: 'duty',
        inspection: 'inspection',
        bank: 'bank_charges',
      } as const))
        if (est[k] !== undefined && est[k] !== null) estimate[kind] = String(est[k])
      const p = computeOrderProfit({
        revenueAed: rev.toFixed(4),
        estimate,
        costs: o.costs.map((c) => ({
          kind: c.kind as CostKind,
          actualAed: c.actualAed?.toFixed(4) ?? null,
        })),
      })
      return [
        {
          ref: o.ref,
          revenueAed: rev.toFixed(4),
          estimatePct: p.marginPct.estimate,
          actualPct: p.marginPct.actual,
        },
      ]
    })
  )
  await opsDb.monthClose.upsert({
    where: { period },
    create: {
      period,
      checks: checks as unknown as Prisma.InputJsonValue,
      summary: summary as unknown as Prisma.InputJsonValue,
    },
    update: {
      checks: checks as unknown as Prisma.InputJsonValue,
      summary: summary as unknown as Prisma.InputJsonValue,
    },
  })
  return {
    period,
    status: existing?.status ?? 'open',
    checks,
    progress: monthProgress(checks),
    summary,
    packSentAt: existing?.packSentAt?.toISOString() ?? null,
    accountantSet: !!money.accountantEmail,
  }
}

/** The Owner closes a month after its pack has gone to the accountant; a closed month is read-only. */
export async function closePeriod(
  by: { id: string; role: 'owner' | 'helper' },
  period: string
): Promise<void> {
  if (by.role !== 'owner') throw new SafeError('Only Krishan closes a month.')
  const m = await opsDb.monthClose.findUnique({
    where: { period },
    select: { status: true, packSentAt: true },
  })
  if (m?.status === 'closed') throw new SafeError('This month is already closed.')
  if (!m?.packSentAt) throw new SafeError('Send the month pack to the accountant first.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        subjectType: 'settings',
        subjectId: by.id,
        changes: [
          { field: `month_close.${period}`, before: m.status, after: 'closed', kind: 'decision' },
        ],
      },
      (t) =>
        t.monthClose.update({
          where: { period },
          data: { status: 'closed', closedById: by.id, closedAt: new Date() },
        })
    )
  }, TX_OPTIONS)
}
