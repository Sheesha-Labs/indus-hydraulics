import {
  add,
  compare,
  div,
  mul,
  parseDecimal,
  sub,
  toDecimalString,
  type DecimalString,
  type Fixed,
} from './decimal'

/**
 * Month close (S27-T06, board 206). Pure, exact decimals.
 *   monthChecks   ordered checks over the month's mirrored data, each pass or fail with what is missing
 *   monthSummary  orders delivered, revenue, margin actual against estimate (revenue-weighted), FX gain or loss
 */
export interface MonthCheck {
  key: string
  label: string
  ok: boolean
  detail: string | null
  href: string | null
}

export function monthChecks(i: {
  invoicesIssued: ReadonlyArray<{ number: string; pushed: boolean }>
  paymentsReceived: ReadonlyArray<{ id: string; allocated: boolean }>
  supplierPosDelivered: ReadonlyArray<{
    supplier: string
    poNumber: string
    orderRef: string
    billBooked: boolean
  }>
  freightBooked: ReadonlyArray<{
    orderRef: string
    forwarderRef: string | null
    costBooked: boolean
  }>
  exportEvidence: ReadonlyArray<{ orderRef: string; complete: boolean }>
  openMatchIssues: number
}): MonthCheck[] {
  const unpushed = i.invoicesIssued.filter((v) => !v.pushed)
  const unmatched = i.paymentsReceived.filter((p) => !p.allocated)
  const checks: MonthCheck[] = [
    {
      key: 'invoices_pushed',
      label: 'All client invoices pushed to Zoho',
      ok: unpushed.length === 0,
      detail: unpushed.length ? unpushed.map((v) => v.number).join(', ') : null,
      href: null,
    },
    {
      key: 'payments_matched',
      label: 'All payments matched',
      ok: unmatched.length === 0,
      detail: unmatched.length ? `${unmatched.length} not matched to an invoice` : null,
      href: '/money',
    },
    ...i.supplierPosDelivered
      .filter((p) => !p.billBooked)
      .map((p) => ({
        key: `bill:${p.poNumber}`,
        label: `Supplier invoice missing · ${p.supplier.split(/\s+/)[0]} ${p.poNumber}, cost not booked`,
        ok: false,
        detail: null,
        href: `/orders/${p.orderRef}/profit`,
      })),
    ...i.freightBooked
      .filter((f) => !f.costBooked)
      .map((f) => ({
        key: `freight:${f.orderRef}`,
        label: `Freight invoice missing · ${f.forwarderRef ?? f.orderRef}`,
        ok: false,
        detail: null,
        href: `/orders/${f.orderRef}/profit`,
      })),
    {
      key: 'export_evidence',
      label: 'Export evidence complete',
      ok: i.exportEvidence.every((e) => e.complete),
      detail:
        i.exportEvidence
          .filter((e) => !e.complete)
          .map((e) => e.orderRef)
          .join(', ') || null,
      href: null,
    },
    {
      key: 'matches',
      label: 'No open supplier matches',
      ok: i.openMatchIssues === 0,
      detail: i.openMatchIssues ? `${i.openMatchIssues} open` : null,
      href: null,
    },
  ]
  if (!i.supplierPosDelivered.some((p) => !p.billBooked))
    checks.splice(2, 0, {
      key: 'bills',
      label: 'Supplier invoices booked',
      ok: true,
      detail: null,
      href: null,
    })
  if (!i.freightBooked.some((f) => !f.costBooked))
    checks.splice(
      checks.findIndex((c) => c.key === 'export_evidence'),
      0,
      { key: 'freight', label: 'Freight invoices booked', ok: true, detail: null, href: null }
    )
  return checks
}

export function monthSummary(
  orders: ReadonlyArray<{
    ref: string
    revenueAed: DecimalString
    estimatePct: DecimalString | null
    actualPct: DecimalString | null
  }>,
  fxGainLossAed: DecimalString = '0'
): {
  ordersDelivered: number
  revenueAed: string
  marginActual: string | null
  marginEstimate: string | null
  fxGainLossAed: string
  perOrder: Array<{
    ref: string
    estimatePct: string | null
    actualPct: string | null
    deltaPts: string | null
  }>
} {
  const weighted = (pick: (o: (typeof orders)[number]) => DecimalString | null) => {
    let rev: Fixed = 0n
    let sum: Fixed = 0n
    for (const o of orders) {
      const p = pick(o)
      if (p === null) continue
      rev = add(rev, o.revenueAed)
      sum = add(sum, mul(o.revenueAed, p))
    }
    return rev > 0n ? toDecimalString(div(sum, rev), 1) : null
  }
  return {
    ordersDelivered: orders.length,
    revenueAed: toDecimalString(
      orders.reduce<Fixed>((s, o) => add(s, o.revenueAed), 0n),
      2
    ),
    marginActual: weighted((o) => o.actualPct),
    marginEstimate: weighted((o) => o.estimatePct),
    fxGainLossAed: toDecimalString(parseDecimal(fxGainLossAed), 2),
    perOrder: orders.map((o) => ({
      ref: o.ref,
      estimatePct: o.estimatePct === null ? null : toDecimalString(o.estimatePct, 1),
      actualPct: o.actualPct === null ? null : toDecimalString(o.actualPct, 1),
      deltaPts:
        o.estimatePct !== null && o.actualPct !== null
          ? toDecimalString(sub(o.actualPct, o.estimatePct), 1)
          : null,
    })),
  }
}

/** "{done} of {total} done". */
export function monthProgress(checks: readonly MonthCheck[]): { done: number; total: number } {
  return { done: checks.filter((c) => c.ok).length, total: checks.length }
}

export const isNegativeDelta = (d: string | null) => d !== null && compare(d, '0') < 0
