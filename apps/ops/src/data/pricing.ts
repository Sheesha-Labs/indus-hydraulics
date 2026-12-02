import 'server-only'
import {
  advanceFromTerms,
  cashNeed,
  clientPayDays,
  formatDecimal,
  mul,
  toDecimalString,
  pctLabel,
  roundingNote,
  type RoundingRule,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access-core'
import type { StoredGuard } from '../server/pricing/guard'
import { REVIEW_SELECT, reviewCardOf, type ReviewCard } from './review'
import { pricingSettings } from '../server/pricing/inputs'

/**
 * Board 154 · Pricing (S17-T02). Two shapes, chosen by who reads (ADR-05): the Owner (or a Helper with "can see
 * margins") gets PricingDTO with landed, margin, markup, gross profit and cash need; a Helper without it gets
 * HelperPricingDTO, a separate type that has no such field, so nothing internal can reach the page. One query for
 * the quotation with its lines (and, for the margin view, the supplier behind each line); settings are cached.
 */
export interface PricingLineSell {
  enquiryLineId: string
  no: number
  description: string
  clientPartNo: string | null
  qty: string
  unitSell: string | null
  amount: string | null
  status: 'priced' | 'price_to_follow' | 'not_quoted'
  statusText: string | null
}

export interface PricingLineFull extends PricingLineSell {
  source: string | null
  landedAed: string | null
  landedQuote: string | null
  marginPct: string | null
  marginInput: string | null
  suggestedPct: string | null
  markupPct: string | null
  marginManual: boolean
  belowFloor: boolean
  floorException: string | null
  rounded: string | null
  last: { text: string; tone: 'n' | 'warn' } | null
  reason: string | null
  why: string
}

interface PricingBase {
  enquiryRef: string
  quotationId: string
  version: number
  number: string | null
  currency: string
  currencies: { code: string; rate: string | null }[]
  totals: { subtotal: string; vat: string; total: string }
}

export interface PricingDTO extends PricingBase {
  view: 'margins'
  lines: PricingLineFull[]
  globalPct: string
  floorPct: number
  hardMinPct: number
  rounding: { value: string; options: { value: string; label: string }[]; note: string }
  internal: {
    landedAed: string
    sellAed: string
    grossProfitAed: string
    marginPct: string
    markupPct: string
    cashNeed: { aed: string; sentence: string } | null
  }
  belowFloor: number[]
  guard: { warnings: number; runAt: string | null }
  why: { lineNo: number; title: string; text: string } | null
}

export interface HelperPricingDTO extends PricingBase {
  view: 'sell'
  lines: PricingLineSell[]
}

export type PricingView = PricingDTO | HelperPricingDTO

const money0 = (v: { toString(): string } | null | undefined) =>
  v === null || v === undefined ? null : formatDecimal(v.toString(), 0).digits
const money2 = (v: { toString(): string } | null | undefined) =>
  v === null || v === undefined ? null : formatDecimal(v.toString(), 2).digits
const pct = (v: { toString(): string } | null | undefined) =>
  v === null || v === undefined ? null : `${pctLabel(v.toString())}%`

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' })

export const ROUNDING_CHOICES = {
  settings: 'Round: as Settings',
  up5: 'Round: up to 5',
  up10: 'Round: up to 10',
  none: 'Round: none (2 dp)',
} as const
export type RoundingChoice = keyof typeof ROUNDING_CHOICES

export function roundingChoiceOf(rule: RoundingRule | null, aedDefault: RoundingRule): RoundingChoice {
  if (!rule || rule.step <= 0.01) return 'none'
  if (
    rule.step === aedDefault.step &&
    rule.stepAbove === aedDefault.stepAbove &&
    rule.threshold === aedDefault.threshold
  )
    return 'settings'
  return rule.step >= 10 ? 'up10' : 'up5'
}

export async function getPricing(
  ref: string,
  user: Pick<OpsUser, 'role' | 'canSeeMargins'>,
  whyLine: number | null = null
): Promise<PricingView | null | 'none'> {
  const margins = user.role === 'owner' || user.canSeeMargins
  const e = await opsDb.enquiry.findUnique({
    where: { ref },
    select: {
      id: true,
      client: { select: { clientProfile: { select: { paymentTermsText: true } } } },
      quotations: {
        where: { status: { in: ['draft', 'awaiting_approval'] }, number: null },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          id: true,
          version: true,
          number: true,
          currency: true,
          fxSnapshot: true,
          roundingRule: true,
          globalMarginPct: true,
          subtotal: true,
          vatAmount: true,
          total: true,
          landedTotalAed: true,
          sellTotalAed: true,
          grossProfitAed: true,
          marginPct: true,
          markupPct: true,
          cashNeedAed: true,
          priceGuard: true,
          priceGuardRunAt: true,
          lines: {
            orderBy: { position: 'asc' },
            select: {
              enquiryLineId: true,
              lineNo: true,
              description: true,
              clientPartNo: true,
              qty: true,
              rate: true,
              amount: true,
              status: true,
              notQuotedReason: true,
              expectedBy: true,
              ...(margins
                ? {
                    costUnitAed: true,
                    costUnitQuote: true,
                    marginPct: true,
                    suggestedMarginPct: true,
                    markupPct: true,
                    marginManual: true,
                    marginReason: true,
                    roundingApplied: true,
                    roundedFrom: true,
                    floorException: true,
                    floorReason: true,
                    lastPriceToClient: true,
                    suggestionEvidence: true,
                    sourceQuoteLine: {
                      select: {
                        quote: {
                          select: {
                            supplierId: true,
                            paymentTerms: true,
                            supplier: { select: { name: true } },
                          },
                        },
                      },
                    },
                  }
                : {}),
            },
          },
        },
      },
    },
  })
  if (!e) return null
  const q = e.quotations[0]
  if (!q) return 'none'
  const fx = (q.fxSnapshot ?? { rates: {} }) as { rates: Record<string, string> }
  const currencies = ['AED', 'USD', 'EUR']
    .filter((c, i, a) => a.indexOf(c) === i)
    .map((code) => ({ code, rate: code === 'AED' ? null : (fx.rates[code] ?? null) }))
  if (!currencies.some((c) => c.code === q.currency))
    currencies.push({ code: q.currency, rate: fx.rates[q.currency] ?? null })
  const base: PricingBase = {
    enquiryRef: ref,
    quotationId: q.id,
    version: q.version,
    number: q.number,
    currency: q.currency,
    currencies,
    totals: {
      subtotal: money2(q.subtotal)!,
      vat: money2(q.vatAmount)!,
      total: money2(q.total)!,
    },
  }
  const sellLine = (l: (typeof q.lines)[number]): PricingLineSell => ({
    enquiryLineId: l.enquiryLineId!,
    no: l.lineNo,
    description: l.description,
    clientPartNo: l.clientPartNo,
    qty: formatDecimal(l.qty.toString(), 0).digits,
    unitSell: money2(l.rate),
    amount: money2(l.amount),
    status: l.status,
    statusText:
      l.status === 'price_to_follow'
        ? `Price to follow${l.expectedBy ? ` · expected by ${l.expectedBy.toISOString().slice(0, 10)}` : ''}`
        : l.status === 'not_quoted'
          ? `Not quoted · ${l.notQuotedReason ?? 'no source available'}`
          : null,
  })
  if (!margins) return { ...base, view: 'sell', lines: q.lines.map(sellLine) }

  const s = await pricingSettings()
  const floor = s.defaults.floorPct
  type FullRow = (typeof q.lines)[number] & {
    costUnitAed: { toString(): string } | null
    costUnitQuote: { toString(): string } | null
    marginPct: { toString(): string } | null
    suggestedMarginPct: { toString(): string } | null
    markupPct: { toString(): string } | null
    marginManual: boolean
    marginReason: string | null
    roundingApplied: string | null
    roundedFrom: { toString(): string } | null
    floorException: boolean
    floorReason: string | null
    lastPriceToClient: unknown
    suggestionEvidence: unknown
    sourceQuoteLine: {
      quote: { supplierId: string; paymentTerms: string | null; supplier: { name: string } }
    } | null
  }
  const lines = (q.lines as FullRow[]).map((l): PricingLineFull => {
    const m = l.marginPct?.toString() ?? null
    const last = l.lastPriceToClient as {
      unitPrice: string
      date: string
      outcome: string
    } | null
    const ev = (l.suggestionEvidence ?? null) as {
      basis?: string
      quotes?: number
      won?: number
      avgPct?: string | null
      valueBand?: [number, number | null]
    } | null
    const band = ev?.valueBand
      ? `value band AED ${(ev.valueBand[0] / 1000).toLocaleString('en-US')}k–${ev.valueBand[1] ? `${(ev.valueBand[1] / 1000).toLocaleString('en-US')}k` : 'more'}`
      : null
    return {
      ...sellLine(l),
      source: l.sourceQuoteLine?.quote.supplier.name ?? null,
      landedAed: money0(l.costUnitAed),
      landedQuote: money2(l.costUnitQuote),
      marginPct: pct(m),
      marginInput: m ? pctLabel(m, 2) : null,
      suggestedPct: pct(l.suggestedMarginPct),
      markupPct: pct(l.markupPct),
      marginManual: l.marginManual,
      belowFloor: !!m && Number(m) < floor && !l.floorException,
      floorException: l.floorException ? l.floorReason : null,
      rounded:
        l.roundingApplied && l.roundingApplied !== '2dp' && l.roundingApplied !== 'manual' && l.roundedFrom
          ? `Rounded from ${money2(l.roundedFrom)}`
          : l.roundingApplied === 'manual'
            ? 'Price typed'
            : null,
      last: last
        ? {
            text: `${money0(last.unitPrice)} · ${MONTH.format(new Date(`${last.date}T00:00:00Z`))} · ${last.outcome === 'open' ? 'sent' : last.outcome}`,
            tone: last.outcome === 'lost' ? 'warn' : 'n',
          }
        : null,
      reason:
        ev?.quotes && ev.avgPct
          ? `You averaged ${pctLabel(ev.avgPct)}% over ${ev.quotes} quote${ev.quotes === 1 ? '' : 's'} · won ${ev.won ?? 0}${band ? `. ${band[0]!.toUpperCase()}${band.slice(1)}` : ''}.`
          : (l.marginReason ?? null),
      why: `?why=${l.lineNo}`,
    }
  })
  const guard = q.priceGuard as unknown as StoredGuard | null
  const rule = (q.roundingRule ?? null) as RoundingRule | null
  const wl = whyLine === null ? null : lines.find((l) => l.no === whyLine)
  return {
    ...base,
    view: 'margins',
    lines,
    globalPct: q.globalMarginPct?.toString() ?? String(s.defaults.marginPct),
    floorPct: floor,
    hardMinPct: s.defaults.hardMinPct,
    rounding: {
      value: roundingChoiceOf(rule, s.aedRule),
      options: (Object.keys(ROUNDING_CHOICES) as RoundingChoice[]).map((k) => ({
        value: k,
        label: ROUNDING_CHOICES[k],
      })),
      note: `Unit sell rounded ${roundingNote(q.currency, rule)}. Change per client.`,
    },
    internal: {
      landedAed: money0(q.landedTotalAed) ?? '0',
      sellAed: money0(q.sellTotalAed) ?? '0',
      grossProfitAed: money0(q.grossProfitAed) ?? '0',
      marginPct: pct(q.marginPct) ?? '—',
      markupPct: pct(q.markupPct) ?? '—',
      cashNeed: (() => {
        const c = cashNeed({
          supplierLines: (q.lines as FullRow[]).flatMap((l) => {
            if (l.status !== 'priced' || !l.sourceQuoteLine || !l.costUnitAed) return []
            const a = advanceFromTerms(l.sourceQuoteLine.quote.paymentTerms)
            return [
              {
                supplierId: l.sourceQuoteLine.quote.supplierId,
                costAed: toDecimalString(mul(l.costUnitAed.toString(), l.qty.toString())),
                advancePct: a.pct,
                advanceDue: a.due,
              },
            ]
          }),
          clientAdvancePct: 0,
          clientPaysDaysAfterDelivery: clientPayDays(
            e.client?.clientProfile?.paymentTermsText ?? null
          ),
        })
        const rest = c.sentence.replace(/^AED [\d,]+: /, '')
        return { aed: formatDecimal(c.aed, 0).digits, sentence: `${rest[0]!.toUpperCase()}${rest.slice(1)}` }
      })(),
    },
    belowFloor: lines.filter((l) => l.belowFloor).map((l) => l.no),
    guard: { warnings: guard?.warnings ?? 0, runAt: q.priceGuardRunAt?.toISOString() ?? null },
    why: wl
      ? {
          lineNo: wl.no,
          title: `Why? · line ${wl.no} margin ${wl.marginPct ?? '—'}`,
          text: wl.reason ?? 'Priced at the quotation’s margin.',
        }
      : null,
  }
}


/**
 * The open #19 cards on this quotation, drawn on Pricing as Review draws them (board 154's "Below floor" card;
 * the price guard links to Review). Never for a Helper without margins.
 */
export async function getPricingCards(
  quotationId: string,
  user: Pick<OpsUser, 'id' | 'role' | 'canSeeMargins'>,
  now = new Date()
): Promise<ReviewCard[]> {
  if (user.role !== 'owner' && !user.canSeeMargins) return []
  const rows = await opsDb.assistantAction.findMany({
    where: {
      actionKey: 'price_quotation',
      subjectId: quotationId,
      surface: 'review',
      state: { in: ['proposed', 'later'] },
    },
    orderBy: { createdAt: 'desc' },
    take: 4,
    ...REVIEW_SELECT,
  })
  return rows.map((r) => reviewCardOf(r, user, now))
}
