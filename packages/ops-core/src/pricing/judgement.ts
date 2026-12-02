import {
  add,
  compare,
  div,
  formatDecimal,
  mul,
  sub,
  toDecimalString,
  type DecimalString,
} from '../money/decimal'
import { marginOf, pctLabel, sellFromMargin } from './margin'
import { roundSell } from './round'
import type { RoundingRule } from './settings'

/**
 * Judgement calls (S17-T06, board 107): a pricing decision with computed consequences, one option card per choice.
 * Every figure is computed here; the model never produces one. No option is offered below the hard minimum (the
 * Assistant never proposes below 5%, C12); the floor itself is a person's decision. The effect of each option is
 * data the #19 effect applies in one transaction; nothing reaches the client without its own Draft-and-ask card.
 */
export type JudgementKind =
  | 'below_floor_line'
  | 'price_ambiguity'
  | 'client_target_price'
  | 'credit_terms'
  | 'alternative_make'

export type JudgementEffect =
  | {
      type: 'reprice_line'
      enquiryLineId: string
      marginPct?: DecimalString
      rate?: DecimalString
      floorException?: boolean
    }
  | { type: 'reprice_lines'; lines: { enquiryLineId: string; rate: DecimalString }[] }
  | { type: 'ask_supplier'; supplierQuoteLineId: string }
  | { type: 'client_reply'; text: string }
  | { type: 'payment_terms'; text: string }
  | { type: 'deviation'; enquiryLineId: string }
  | { type: 'none' }

export interface JudgementOption {
  key: string
  label: string
  consequence: string
  effect: JudgementEffect
}

const money = (v: DecimalString) => formatDecimal(v, 2).digits
const pct = (v: DecimalString) => `${pctLabel(v)}%`

/** The quotation's margin on sell once one line's total changes, from the other lines' sell and landed totals. */
export function quotationMarginAfter(
  others: { sell: DecimalString; landed: DecimalString },
  line: { rate: DecimalString; landedUnit: DecimalString; qty: DecimalString }
): DecimalString {
  const sell = add(others.sell, mul(line.rate, line.qty))
  const landed = add(others.landed, mul(line.landedUnit, line.qty))
  return marginOf(sell, landed)
}

export interface BelowFloorContext {
  lineNo: number
  enquiryLineId: string
  currency: string
  landedUnit: DecimalString
  qty: DecimalString
  proposedPct: DecimalString
  floorPct: number
  hardMinPct: number
  rule: RoundingRule | null
  /** Sell and landed totals of every OTHER priced line, in the quotation currency. */
  others: { sell: DecimalString; landed: DecimalString }
  supplier?: { name: string; supplierQuoteLineId: string } | null
}

export function belowFloorOptions(c: BelowFloorContext): JudgementOption[] {
  const proposed =
    compare(c.proposedPct, String(c.hardMinPct)) < 0 ? String(c.hardMinPct) : c.proposedPct
  const at = roundSell(sellFromMargin(c.landedUnit, proposed), c.rule).value
  const floor = roundSell(sellFromMargin(c.landedUnit, String(c.floorPct)), c.rule).value
  const after = quotationMarginAfter(c.others, { rate: at, landedUnit: c.landedUnit, qty: c.qty })
  return [
    {
      key: 'approve_at',
      label: `Approve at ${pct(proposed)}`,
      consequence: `${c.currency} ${money(at)} ea; quotation margin ${pct(after)}; logged as an exception on this client`,
      effect: {
        type: 'reprice_line',
        enquiryLineId: c.enquiryLineId,
        marginPct: proposed,
        floorException: true,
      },
    },
    {
      key: 'keep_floor',
      label: `Keep ${c.floorPct}% and risk losing the line`,
      consequence: `${c.currency} ${money(floor)} ea`,
      effect: {
        type: 'reprice_line',
        enquiryLineId: c.enquiryLineId,
        marginPct: String(c.floorPct),
        floorException: false,
      },
    },
    ...(c.supplier
      ? [
          {
            key: 'ask_supplier',
            label: `Ask ${c.supplier.name} for a better price first`,
            consequence:
              'The quotation waits up to 1 working day; the ask is drafted from purchase@',
            effect: {
              type: 'ask_supplier' as const,
              supplierQuoteLineId: c.supplier.supplierQuoteLineId,
            },
          },
        ]
      : []),
  ]
}

export interface DiscountContext {
  discountPct: DecimalString
  currency: string
  /** The quotation's sell and landed totals in its own currency. */
  sell: DecimalString
  landed: DecimalString
  lines: { enquiryLineId: string; rate: DecimalString }[]
  clientName: string
  hardMinPct: number
}

function discounted(lines: DiscountContext['lines'], p: DecimalString) {
  const keep = toDecimalString(div(sub('100', p), '100'))
  return lines.map((l) => ({
    enquiryLineId: l.enquiryLineId,
    rate: toDecimalString(mul(l.rate, keep), 2),
  }))
}

export function discountOptions(c: DiscountContext): JudgementOption[] {
  const before = marginOf(c.sell, c.landed)
  const half = toDecimalString(div(c.discountPct, '2'), 2)
  const afterOf = (p: DecimalString) =>
    marginOf(toDecimalString(mul(c.sell, toDecimalString(div(sub('100', p), '100')))), c.landed)
  const full = afterOf(c.discountPct)
  const halfAfter = afterOf(half)
  const fullOk = compare(full, String(c.hardMinPct)) >= 0
  return [
    ...(fullOk
      ? [
          {
            key: 'give',
            label: `Give ${pct(c.discountPct)}`,
            consequence: `Margin ${pct(before)} → ${pct(full)}; every line repriced`,
            effect: { type: 'reprice_lines' as const, lines: discounted(c.lines, c.discountPct) },
          },
        ]
      : []),
    {
      key: 'offer_half',
      label: `Offer ${pct(half)}`,
      consequence: `Margin ${pct(halfAfter)}; drafts the reply in the client’s thread`,
      effect: {
        type: 'client_reply',
        text: `Thank you for your message. We have reviewed our prices and can offer a further ${pct(half)} discount on the quotation. We will send the revised quotation once you confirm.`,
      },
    },
    {
      key: 'decline',
      label: 'Decline',
      consequence: 'Drafts a polite reply keeping our prices',
      effect: {
        type: 'client_reply',
        text: 'Thank you for your message. Our prices are already at our best level for this scope, and we are unable to offer a further discount. We remain at your disposal for any question.',
      },
    },
  ]
}

export interface TargetContext {
  currency: string
  hardMinPct: number
  rule: RoundingRule | null
  lines: {
    lineNo: number
    enquiryLineId: string
    ours: DecimalString
    target: DecimalString
    landedUnit: DecimalString
  }[]
}

export function targetOptions(c: TargetContext): { options: JudgementOption[]; refused: number[] } {
  const meet = c.lines.map((l) => ({ ...l, margin: marginOf(l.target, l.landedUnit) }))
  const refused = meet
    .filter((l) => compare(l.margin, String(c.hardMinPct)) < 0)
    .map((l) => l.lineNo)
  const halfway = c.lines.map((l) => {
    const rate = roundSell(toDecimalString(div(add(l.ours, l.target), '2')), c.rule).value
    return { ...l, rate, margin: marginOf(rate, l.landedUnit) }
  })
  const describe = (xs: { lineNo: number; margin: DecimalString }[]) =>
    xs.map((x) => `line ${x.lineNo} ${pct(x.margin)}`).join(', ')
  return {
    refused,
    options: [
      ...(refused.length
        ? []
        : [
            {
              key: 'meet_target',
              label: 'Meet the target',
              consequence: `Margin after: ${describe(meet)}`,
              effect: {
                type: 'reprice_lines' as const,
                lines: meet.map((l) => ({
                  enquiryLineId: l.enquiryLineId,
                  rate: toDecimalString(l.target, 2),
                })),
              },
            },
          ]),
      {
        key: 'halfway',
        label: 'Meet halfway',
        consequence: `Margin after: ${describe(halfway)}`,
        effect: {
          type: 'reprice_lines',
          lines: halfway.map((l) => ({ enquiryLineId: l.enquiryLineId, rate: l.rate })),
        },
      },
      {
        key: 'decline',
        label: 'Decline with a reason',
        consequence: 'Drafts a reply keeping our prices',
        effect: {
          type: 'client_reply',
          text: 'Thank you for sharing your target. Our prices reflect the specified makes and delivery, and we are unable to meet the target on these lines. We remain at your disposal.',
        },
      },
    ],
  }
}

export interface CreditContext {
  currentDays: number | null
  askedDays: number
  overdue: { ref: string; days: number } | null
  avgDaysToPay: number | null
  exposureAed: DecimalString | null
}

export function creditOptions(c: CreditContext): JudgementOption[] {
  const now = c.currentDays === null ? 'the current terms' : `${c.currentDays} days`
  return [
    {
      key: 'keep',
      label: `Keep ${now}`,
      consequence: 'Drafts a reply keeping the payment terms',
      effect: {
        type: 'client_reply',
        text: `Thank you for your request. We are unable to extend the payment terms at this stage and will keep ${now} on this quotation.`,
      },
    },
    ...(c.overdue
      ? [
          {
            key: 'after_paid',
            label: `${c.askedDays} days once ${c.overdue.ref} is paid`,
            consequence: `${c.overdue.ref} is ${c.overdue.days} days overdue; drafts the reply with the condition`,
            effect: {
              type: 'client_reply' as const,
              text: `Thank you for your request. We can offer ${c.askedDays} days payment once invoice ${c.overdue.ref} is settled.`,
            },
          },
        ]
      : []),
    {
      key: 'grant',
      label: `Grant ${c.askedDays} days now`,
      consequence: c.exposureAed
        ? `Cash exposure up to AED ${formatDecimal(c.exposureAed, 0).digits} (from the client record)`
        : 'Cash exposure from the client record',
      effect: { type: 'payment_terms', text: `${c.askedDays} days from delivery` },
    },
  ]
}

export interface AlternativeContext {
  lineNo: number
  enquiryLineId: string
  asked: string
  offered: string
}

export function alternativeOptions(c: AlternativeContext): JudgementOption[] {
  return [
    {
      key: 'quote_alternative',
      label: 'Quote as an alternative line',
      consequence: `${c.offered} for ${c.asked} is printed as a deviation on line ${c.lineNo}`,
      effect: { type: 'deviation', enquiryLineId: c.enquiryLineId },
    },
    {
      key: 'ask_client',
      label: 'Ask the client first',
      consequence: 'Adds the question to the client questions (#7)',
      effect: {
        type: 'client_reply',
        text: `Regarding line ${c.lineNo}: ${c.asked} is not available in time; we can offer ${c.offered}. Please confirm whether this is acceptable.`,
      },
    },
    {
      key: 'decline',
      label: 'Decline',
      consequence: 'Line stays as asked',
      effect: { type: 'none' },
    },
  ]
}
