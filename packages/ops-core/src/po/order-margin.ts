// Margins on the order and the cash effect of a payment-term change (S22-T04, board 69 rail). Pure.

/**
 * As quoted: the quotation's margin. As ordered: (PO revenue − landed for the ordered quantities) / PO revenue, at
 * the quotation's locked landed cost per unit. Worst case: (gross profit − the maximum penalty) / revenue, the
 * penalty capped at cap% of the order value. Percent with one decimal; null where a figure is missing.
 */
export function orderMargins(i: {
  asQuotedPct: number | null
  lines: ReadonlyArray<{ qty: number; rate: number | null; landedUnit: number | null }>
  penaltyCapPct: number | null
}): {
  asQuoted: number | null
  asOrdered: number | null
  worstCase: number | null
  revenue: number
  maxPenalty: number | null
} {
  let revenue = 0
  let landed = 0
  let complete = true
  for (const l of i.lines) {
    if (l.rate === null || l.landedUnit === null) {
      complete = false
      continue
    }
    revenue += l.qty * l.rate
    landed += l.qty * l.landedUnit
  }
  const r1 = (x: number) => Math.round(x * 10) / 10
  const asOrdered = complete && revenue > 0 ? r1(((revenue - landed) / revenue) * 100) : null
  const maxPenalty =
    i.penaltyCapPct !== null && revenue > 0 ? (revenue * i.penaltyCapPct) / 100 : null
  const worstCase =
    asOrdered !== null && maxPenalty !== null
      ? r1(((revenue - landed - maxPenalty) / revenue) * 100)
      : asOrdered
  return {
    asQuoted: i.asQuotedPct === null ? null : r1(i.asQuotedPct),
    asOrdered,
    worstCase,
    revenue,
    maxPenalty,
  }
}

/** "Cash: 30 more days on USD 160.8k": extra balance days times the balance amount. Null when nothing changes. */
export function cashEffect(i: {
  oursDays: number | null
  theirsDays: number | null
  advancePct: number
  orderValue: number
  currency: string
}): { extraDays: number; balance: number; text: string } | null {
  if (i.oursDays === null || i.theirsDays === null || i.theirsDays <= i.oursDays) return null
  const balance = i.orderValue * (1 - i.advancePct / 100)
  const k = balance >= 1000 ? `${(balance / 1000).toFixed(1)}k` : balance.toFixed(0)
  return {
    extraDays: i.theirsDays - i.oursDays,
    balance,
    text: `Cash: ${i.theirsDays - i.oursDays} more days on ${i.currency} ${k}`,
  }
}
