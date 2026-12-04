import 'server-only'
import {
  carryCostPerDay,
  computeOrderProfit,
  costsBooked,
  COST_KINDS,
  type CostKind,
  type OrderProfit,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'
import { can, type OpsUser } from '../../lib/access-core'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { getSettings } from '../settings/get'
import { changeOrderStage } from './stage'

/**
 * Board 73 · order profit (S26-T04). Estimate (at quotation) against actual (costs booked), per cost kind and in
 * total, margin on sell against the 12% floor, the cost of money still owed, and the close rule: the Owner closes a
 * paid order whose costs are all booked, which makes the margin final. A Helper without canSeeMargins gets no cost,
 * profit or margin figure: they are removed here, never sent to the browser.
 *
 * Zoho bills naming our PO are booked as supplier costs by the poll (server/zoho/bills.ts, once bills read access is
 * granted); other costs are booked by a person with a reason. (decision) Vendor payments are not read into the FX of
 * payment yet, and the lessons card is not built.
 */
const key = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null)

export interface ProfitView {
  ref: string
  orderId: string
  stage: string
  masked: boolean
  profit: OrderProfit | null
  revenue: string
  outstanding: string
  carryPerDay: string | null
  carryPct: number
  balanceDue: string | null
  checklist: ReturnType<typeof costsBooked>
  final: boolean
}

export async function profitView(ref: string, viewer: OpsUser): Promise<ProfitView | null> {
  const o = await opsDb.order.findUnique({
    where: { ref },
    select: {
      id: true,
      ref: true,
      stage: true,
      orderValue: true,
      currency: true,
      estimateAed: true,
      profitFinalAt: true,
      costs: { select: { kind: true, actualAed: true } },
      clientInvoices: {
        where: { status: { not: 'void' }, kind: { not: 'credit_note' } },
        select: { status: true, amountDue: true, amountPaid: true, dueAt: true, kind: true },
      },
    },
  })
  if (!o) return null
  const [[p], rate] = await Promise.all([
    getSettings(['profit'] as const),
    o.currency === 'AED'
      ? null
      : opsDb.fxRate.findFirst({
          where: { currency: o.currency, rateDate: { lte: new Date() } },
          orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
          select: { rateToAed: true },
        }),
  ])
  const revenueAed =
    o.currency === 'AED' ? o.orderValue : rate ? o.orderValue.mul(rate.rateToAed) : null
  const est = (o.estimateAed ?? {}) as Record<string, string | number | undefined>
  const estimate: Partial<Record<CostKind, string>> = {}
  const map: Record<string, CostKind> = {
    supplier: 'supplier',
    freight: 'freight',
    duty: 'duty',
    inspection: 'inspection',
    bank: 'bank_charges',
  }
  for (const [k, kind] of Object.entries(map))
    if (est[k] !== undefined && est[k] !== null) estimate[kind] = String(est[k])
  const profit = revenueAed
    ? computeOrderProfit({
        revenueAed: revenueAed.toFixed(4),
        estimate,
        costs: o.costs.map((c) => ({
          kind: c.kind as CostKind,
          actualAed: c.actualAed?.toFixed(4) ?? null,
        })),
      })
    : null
  const outstanding = o.clientInvoices.reduce(
    (s, c) => s.add(c.amountDue).sub(c.amountPaid),
    new Prisma.Decimal(0)
  )
  const paid = o.clientInvoices.length > 0 && o.clientInvoices.every((c) => c.status === 'paid')
  const due =
    o.clientInvoices
      .filter((c) => c.status !== 'paid' && c.dueAt)
      .map((c) => key(c.dueAt)!)
      .sort()[0] ?? null
  const masked = !can(viewer, 'canSeeMargins')
  return {
    ref: o.ref,
    orderId: o.id,
    stage: o.stage,
    masked,
    profit: masked ? null : profit,
    revenue: (revenueAed ?? o.orderValue).toFixed(2),
    outstanding: outstanding.toFixed(2),
    carryPerDay: outstanding.gt(0)
      ? carryCostPerDay(outstanding.toFixed(4), String(p.carryingCostPct))
      : null,
    carryPct: p.carryingCostPct,
    balanceDue: due,
    checklist: costsBooked({ rows: profit?.rows ?? [], invoicesPaid: paid, balanceDue: due }),
    final: !!o.profitFinalAt,
  }
}

/** Book a cost against the order (a person, with a reason): converted to AED at the latest CBUAE rate. */
export async function bookCost(
  by: { id: string },
  i: { orderRef: string; kind: CostKind; amount: string; currency: string; note: string }
): Promise<void> {
  if (!COST_KINDS.includes(i.kind)) throw new SafeError('Pick a cost kind.')
  if (!/^\d+(?:\.\d{1,4})?$/.test(i.amount)) throw new SafeError('Enter the amount as a number.')
  const o = await opsDb.order.findUnique({
    where: { ref: i.orderRef },
    select: { id: true, enquiryId: true, profitFinalAt: true },
  })
  if (!o) throw new SafeError('That order was not found.')
  if (o.profitFinalAt) throw new SafeError('The order is closed; its profit is final.')
  const ccy = i.currency.toUpperCase()
  const rate =
    ccy === 'AED'
      ? new Prisma.Decimal(1)
      : (
          await opsDb.fxRate.findFirst({
            where: { currency: ccy, rateDate: { lte: new Date() } },
            orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
            select: { rateToAed: true },
          })
        )?.rateToAed
  if (!rate) throw new SafeError(`No ${ccy} rate on file.`)
  const aed = new Prisma.Decimal(i.amount).mul(rate).toDecimalPlaces(2)
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        enquiryId: o.enquiryId,
        subjectType: 'order',
        subjectId: o.id,
        changes: [
          {
            field: `cost.${i.kind}`,
            before: null,
            after: `${ccy} ${i.amount} (AED ${aed.toFixed(2)})`,
            kind: 'other',
            sensitive: true,
          },
        ],
        note: i.note.trim(),
      },
      (t) =>
        t.orderCost.create({
          data: {
            orderId: o.id,
            kind: i.kind,
            actualAmount: new Prisma.Decimal(i.amount),
            actualCurrency: ccy,
            actualAed: aed,
            bookedAt: new Date(),
            note: i.note.trim() || null,
          },
        })
    )
  }, TX_OPTIONS)
}

/** "Close when paid" (the Owner's): every client invoice paid and every cost booked; then the margin is final. */
export async function closeOrderWhenPaid(
  by: { id: string; role: 'owner' | 'helper' },
  viewer: OpsUser,
  ref: string
): Promise<void> {
  if (by.role !== 'owner') throw new SafeError('Only Krishan closes an order.')
  const v = await profitView(ref, viewer)
  if (!v) throw new SafeError('That order was not found.')
  if (v.final) throw new SafeError('The order is already closed.')
  if (!v.checklist.complete)
    throw new SafeError(
      `Not yet: ${v.checklist.rows
        .filter((r) => !r.done)
        .map((r) => r.label)
        .join(', ')}.`
    )
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    await tx.order.update({ where: { id: v.orderId }, data: { profitFinalAt: new Date() } })
    const stage = (
      await tx.order.findUniqueOrThrow({ where: { id: v.orderId }, select: { stage: true } })
    ).stage
    if (stage === 'paid')
      await changeOrderStage(tx, {
        orderId: v.orderId,
        to: 'closed',
        ctx: { profitFinal: true },
        actor: { kind: 'user', id: by.id },
        note: 'Closed when paid; margin final',
      })
  }, TX_OPTIONS)
}
