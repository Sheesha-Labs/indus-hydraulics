import {
  add,
  compare,
  div,
  mul,
  parseDecimal,
  sub,
  toDecimalString,
  type Fixed,
} from '../money/decimal'

/**
 * Order profit (S26-T04, board 73). Pure, exact decimals, AED. Revenue is the order value excluding VAT; each cost
 * kind compares the estimate at quotation (order.estimateAed) with what was booked; a kind not yet booked uses its
 * estimate and makes the result provisional. Margin is on sell; the floor is 12% (C12).
 */
export const COST_KINDS = [
  'supplier',
  'freight',
  'duty',
  'inspection',
  'bank_charges',
  'insurance',
  'storage',
  'restocking',
  'other',
] as const
export type CostKind = (typeof COST_KINDS)[number]

export interface ProfitCost {
  kind: CostKind
  /** AED, booked; null when not booked yet. */
  actualAed: string | null
}

export interface ProfitRow {
  kind: CostKind
  estimate: string | null
  actual: string | null
  /** actual − estimate; positive = costs more than planned. */
  variance: string | null
  booked: boolean
}

export interface OrderProfit {
  revenue: string
  landed: { estimate: string; actual: string }
  grossProfit: { estimate: string; actual: string }
  marginPct: {
    estimate: string | null
    actual: string | null
    deltaPts: string | null
    belowFloor: boolean
  }
  rows: ProfitRow[]
  provisional: boolean
}

const m2 = (v: Fixed) => toDecimalString(v, 2)

export function computeOrderProfit(i: {
  revenueAed: string
  estimate: Partial<Record<CostKind, string>>
  costs: readonly ProfitCost[]
  floorPct?: string
}): OrderProfit {
  const kinds = COST_KINDS.filter(
    (k) => i.estimate[k] !== undefined || i.costs.some((c) => c.kind === k)
  )
  let est: Fixed = 0n
  let act: Fixed = 0n
  let provisional = false
  const rows: ProfitRow[] = kinds.map((kind) => {
    const e = i.estimate[kind] !== undefined ? parseDecimal(i.estimate[kind]!) : null
    const booked = i.costs.filter((c) => c.kind === kind && c.actualAed !== null)
    const a = booked.length ? booked.reduce<Fixed>((s, c) => add(s, c.actualAed!), 0n) : null
    if (a === null) provisional = true
    est = add(est, e ?? 0n)
    act = add(act, a ?? e ?? 0n)
    return {
      kind,
      estimate: e === null ? null : m2(e),
      actual: a === null ? null : m2(a),
      variance: a !== null && e !== null ? m2(sub(a, e)) : null,
      booked: a !== null,
    }
  })
  const rev = parseDecimal(i.revenueAed)
  const gpE = sub(rev, est)
  const gpA = sub(rev, act)
  const pct = (gp: Fixed) => (rev > 0n ? mul(div(gp, rev), '100') : null)
  const pE = pct(gpE)
  const pA = pct(gpA)
  return {
    revenue: m2(rev),
    landed: { estimate: m2(est), actual: m2(act) },
    grossProfit: { estimate: m2(gpE), actual: m2(gpA) },
    marginPct: {
      estimate: pE === null ? null : toDecimalString(pE, 1),
      actual: pA === null ? null : toDecimalString(pA, 1),
      deltaPts: pE !== null && pA !== null ? toDecimalString(sub(pA, pE), 1) : null,
      belowFloor: pA !== null && compare(pA, i.floorPct ?? '12') < 0,
    },
    rows,
    provisional,
  }
}

/** The cost of money tied up: outstanding × rate% / 365 per day (2 dp). */
export function carryCostPerDay(outstanding: string, ratePct: string): string {
  return toDecimalString(div(mul(outstanding, div(ratePct, '100')), '365'), 2)
}

export interface CostsBookedRow {
  label: string
  done: boolean
}

/** The close checklist: every cost kind booked and every client invoice paid. */
export function costsBooked(i: {
  rows: readonly ProfitRow[]
  invoicesPaid: boolean
  balanceDue: string | null
}): {
  rows: CostsBookedRow[]
  complete: boolean
} {
  const rows: CostsBookedRow[] = [
    ...i.rows.map((r) => ({ label: `${r.kind.replace('_', ' ')} booked`, done: r.booked })),
    {
      label: i.invoicesPaid
        ? 'Client paid in full'
        : `Client balance due${i.balanceDue ? ` ${i.balanceDue}` : ''}`,
      done: i.invoicesPaid,
    },
  ]
  return { rows, complete: rows.every((r) => r.done) }
}
