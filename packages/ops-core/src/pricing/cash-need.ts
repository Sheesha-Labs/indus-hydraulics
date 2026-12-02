import {
  add,
  compare,
  div,
  formatDecimal,
  mul,
  sub,
  toDecimalString,
  type DecimalString,
  type Fixed,
} from '../money/decimal'

/**
 * Cash need (board 154): supplier advances due before the client pays. Advances due with the PO or before
 * shipment count; a supplier paid on credit does not. A client advance received with its PO offsets it. The
 * sentence reads like the board: "AED 48,000: two suppliers 30% with PO; client pays 30 days after delivery".
 * Internal only (margins and costs).
 */
export type AdvanceDue = 'with_po' | 'before_shipment' | 'none'

export interface CashNeedInput {
  supplierLines: readonly {
    supplierId: string
    costAed: DecimalString
    advancePct: number
    advanceDue: AdvanceDue
  }[]
  clientAdvancePct: number
  /** The client's advance in AED is this percent of the sell total. */
  sellTotalAed?: DecimalString | null
  clientPaysDaysAfterDelivery: number | null
}

export interface CashNeed {
  aed: DecimalString
  bySupplier: { supplierId: string; aed: DecimalString; pct: number; due: AdvanceDue }[]
  sentence: string
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const count = (n: number, noun: string) => `${WORDS[n] ?? String(n)} ${noun}${n === 1 ? '' : 's'}`
const DUE: Record<AdvanceDue, string> = {
  with_po: 'with PO',
  before_shipment: 'before shipment',
  none: 'on credit',
}

export function cashNeed(i: CashNeedInput): CashNeed {
  const per = new Map<string, { cost: Fixed; pct: number; due: AdvanceDue }>()
  for (const l of i.supplierLines) {
    const cur = per.get(l.supplierId)
    per.set(l.supplierId, {
      cost: add(cur?.cost ?? 0n, l.costAed),
      pct: l.advancePct,
      due: l.advanceDue,
    })
  }
  const bySupplier = [...per.entries()]
    .filter(([, v]) => v.due !== 'none' && v.pct > 0)
    .map(([supplierId, v]) => ({
      supplierId,
      aed: toDecimalString(mul(v.cost, toDecimalString(div(String(v.pct), '100'))), 2),
      pct: v.pct,
      due: v.due,
    }))
  const advances = bySupplier.reduce<Fixed>((s, b) => add(s, b.aed), 0n)
  const clientAdvance =
    i.clientAdvancePct > 0 && i.sellTotalAed
      ? mul(i.sellTotalAed, toDecimalString(div(String(i.clientAdvancePct), '100')))
      : 0n
  const need = sub(advances, clientAdvance)
  const aed = toDecimalString(compare(need, '0') > 0 ? need : 0n, 2)

  const groups = new Map<string, number>()
  for (const b of bySupplier) {
    const k = `${b.pct}% ${DUE[b.due]}`
    groups.set(k, (groups.get(k) ?? 0) + 1)
  }
  const supplierPart = groups.size
    ? [...groups.entries()].map(([k, n]) => `${count(n, 'supplier')} ${k}`).join(', ')
    : 'no supplier asks for an advance'
  const clientPart =
    i.clientAdvancePct > 0
      ? `client pays ${i.clientAdvancePct}% with its PO`
      : i.clientPaysDaysAfterDelivery === null
        ? 'client payment terms not recorded'
        : i.clientPaysDaysAfterDelivery === 0
          ? 'client pays on delivery'
          : `client pays ${i.clientPaysDaysAfterDelivery} days after delivery`
  return {
    aed,
    bySupplier,
    sentence: `AED ${formatDecimal(aed, 0).digits}: ${supplierPart}; ${clientPart}`,
  }
}

/**
 * A supplier's advance from its quote's payment terms text: "30% advance with PO", "50% before shipment",
 * "100% against proforma". Terms that name no percentage are credit (no advance).
 */
export function advanceFromTerms(text: string | null | undefined): {
  pct: number
  due: AdvanceDue
} {
  const t = (text ?? '').toLowerCase()
  const m = /(\d{1,3})\s*%/.exec(t)
  if (!m)
    return /\b(advance|prepay|proforma|pro-forma|before (shipment|dispatch))\b/.test(t)
      ? { pct: 100, due: /before (shipment|dispatch)/.test(t) ? 'before_shipment' : 'with_po' }
      : { pct: 0, due: 'none' }
  const pct = Math.min(100, Number(m[1]))
  // The clause the first percentage sits in decides ("30% advance with PO, balance before shipment").
  const clause = t.slice(m.index).split(/[,;.]/)[0] ?? ''
  if (
    /advance|with (the )?(po|order)|against (po|proforma|pro-forma|order)|down ?payment|prepay/.test(
      clause
    )
  )
    return { pct, due: 'with_po' }
  if (
    /before (shipment|dispatch|delivery)|prior to (shipment|dispatch)|against (b\/?l|shipping)/.test(
      clause
    )
  )
    return { pct, due: 'before_shipment' }
  return { pct: 0, due: 'none' }
}

/** "30 days from delivery" → 30; "on delivery" → 0; null when the terms say nothing countable. */
export function clientPayDays(text: string | null | undefined): number | null {
  const t = (text ?? '').toLowerCase()
  const m = /(\d{1,3})\s*days?/.exec(t)
  if (m) return Number(m[1])
  if (/(on|upon|cash against) delivery|\bcod\b/.test(t)) return 0
  return null
}
