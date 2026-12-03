import 'server-only'
import {
  add,
  advanceFromTerms,
  cashNeed,
  clientPayDays,
  compare,
  div,
  markupOf,
  marginOf,
  mul,
  parseClientRounding,
  quoteTotals,
  roundSell,
  ruleFor,
  sellFromMargin,
  sub,
  suggestMargin,
  toDecimalString,
  type DecimalString,
  type Fixed,
  type FxSnapshot,
  type LastPrice,
  type QuoteVatTreatment,
  type RoundingRule,
  type Suggestion,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { walkEnquiryTo } from '../enquiry/transition'
import { lastPrices, marginHistory, priceHistory } from './history'
import { latestSnapshot, pricingSettings, type PricingSettings } from './inputs'

/**
 * The draft quotation and its prices (S17-T02, board 154; C12, C13, C38). Prices are code, never model output
 * (ADR-08): per line the landed unit (S16, AED) in the quotation currency at the quotation's FX snapshot, a margin
 * (a person's own, else the slider, else the suggestion from history), sell = landed / (1 − margin), rounded up by
 * the rule (the client's own, else Settings). Lines without a source are "Price to follow"; a regretted, no-source
 * or not-quoted line is "Not quoted" with its reason.
 *
 * One function prices everything; a change (slider, a line's margin or rate, rounding, currency) is applied to the
 * stored state and the whole quotation is recomputed in one transaction, guarded by the quotation's version.
 * Internal economics (landed, sell, GP, margin, markup, cash need) are stored for the Owner only.
 */
export type PricingChange =
  | { kind: 'global'; pct: DecimalString }
  | { kind: 'line_margin'; enquiryLineId: string; pct: DecimalString | null }
  | { kind: 'line_rate'; enquiryLineId: string; rate: DecimalString }
  | {
      kind: 'line_status'
      enquiryLineId: string
      status: 'priced' | 'not_quoted'
      reason: string | null
    }
  | { kind: 'line_vat'; enquiryLineId: string; vat: 'export_zero_rated' | 'local_standard' }
  | { kind: 'vat'; treatment: QuoteVatTreatment }
  | { kind: 'rounding'; rule: RoundingRule | null }
  | { kind: 'currency'; currency: string }

export interface PricedResult {
  quotationId: string
  version: number
  created: boolean
  /** Lines below the floor without the Owner's exception, by line no. */
  belowFloor: number[]
}

const OPEN = ['draft', 'awaiting_approval'] as const
const NOT_QUOTED: ReadonlySet<string> = new Set(['not_quoted', 'no_source', 'regretted'])
const REGRET_WORD: Record<string, string> = {
  not_our_range: 'not in our range',
  no_source_found: 'no source available',
  obsolete: 'obsolete',
  client_dropped: 'withdrawn by the client',
  deadline_too_short: 'deadline too short',
  client_unresponsive: 'no reply from the client',
  other: 'not available',
}

const d4 = (v: Prisma.Decimal | null | undefined): DecimalString | null =>
  v === null || v === undefined ? null : v.toDecimalPlaces(4).toString()

/** Landed AED → the quotation currency at the snapshot (4 dp). */
export function toQuoteCurrency(
  aed: DecimalString,
  currency: string,
  fx: FxSnapshot
): DecimalString {
  if (currency === 'AED') return toDecimalString(aed)
  const rate = fx.rates[currency]
  if (!rate)
    throw new SafeError(`No ${currency} rate is stored; quote in AED or fetch today’s rates.`)
  return toDecimalString(div(aed, rate))
}

async function loadEnquiry(enquiryId: string) {
  return opsDb.enquiry.findUniqueOrThrow({
    where: { id: enquiryId },
    select: {
      id: true,
      ref: true,
      clientId: true,
      contactId: true,
      clientRef: true,
      requestedIncoterm: true,
      deliveryPoint: true,
      client: {
        select: {
          country: true,
          clientProfile: {
            select: {
              quotingCurrency: true,
              vatTreatmentDefault: true,
              termsPresetId: true,
              roundingRule: true,
              paymentTermsText: true,
            },
          },
        },
      },
      lines: {
        where: { status: { not: 'cancelled' } },
        orderBy: { no: 'asc' },
        select: {
          id: true,
          no: true,
          description: true,
          clientPartNo: true,
          qty: true,
          uom: true,
          status: true,
          notQuotedReason: true,
          regretReason: true,
          followBy: true,
          partId: true,
          tradeGroup: { select: { tradeId: true } },
          selections: {
            where: { isCurrent: true },
            take: 1,
            select: {
              supplierQuoteLine: {
                select: {
                  id: true,
                  leadTimeDays: true,
                  leadTimeText: true,
                  quote: {
                    select: { supplierId: true, validUntil: true, paymentTerms: true },
                  },
                  landedCosts: {
                    where: { isCurrent: true },
                    take: 1,
                    select: { landedUnitAed: true },
                  },
                },
              },
            },
          },
        },
      },
    },
  })
}
type Enq = Awaited<ReturnType<typeof loadEnquiry>>

const quotationSelect = {
  id: true,
  version: true,
  currency: true,
  vatTreatment: true,
  fxSnapshot: true,
  roundingRule: true,
  globalMarginPct: true,
  lines: {
    select: {
      id: true,
      enquiryLineId: true,
      marginPct: true,
      marginManual: true,
      rate: true,
      roundingApplied: true,
      floorException: true,
      floorReason: true,
      floorApprovedById: true,
      vatTreatment: true,
      notQuotedReason: true,
      status: true,
    },
  },
} satisfies Prisma.QuotationSelect

/** The enquiry's id from its ref, for the Pricing and Quotation actions. */
export async function enquiryIdOf(enquiryRef: string): Promise<string> {
  const e = await opsDb.enquiry.findUnique({ where: { ref: enquiryRef }, select: { id: true } })
  if (!e) throw new SafeError('That enquiry was not found.')
  return e.id
}

export async function openQuotationOf(enquiryId: string) {
  return opsDb.quotation.findFirst({
    where: {
      enquiryId,
      status: { in: [...OPEN] },
      // S23: a revision draft (R2) is the enquiry's open quotation until it is sent; a supplementary is priced apart.
      kind: { in: ['standard', 'revision'] },
      number: null,
    },
    orderBy: { createdAt: 'desc' },
    select: quotationSelect,
  })
}

interface LinePlan {
  enquiryLineId: string
  position: number
  lineNo: number
  description: string
  clientPartNo: string | null
  qty: DecimalString
  uom: string
  status: 'priced' | 'price_to_follow' | 'not_quoted'
  notQuotedReason: string | null
  expectedBy: Date | null
  leadWeeks: DecimalString | null
  leadText: string | null
  rate: DecimalString | null
  costUnitAed: DecimalString | null
  costUnitQuote: DecimalString | null
  suggestedMarginPct: DecimalString | null
  marginPct: DecimalString | null
  markupPct: DecimalString | null
  marginManual: boolean
  marginReason: string | null
  roundingApplied: string | null
  roundedFrom: DecimalString | null
  sourceQuoteLineId: string | null
  lastPriceToClient: LastPrice | null
  suggestion: Suggestion | null
  floorException: boolean
  floorReason: string | null
  floorApprovedById: string | null
  vatTreatment: 'export_zero_rated' | 'local_standard' | null
  supplier: { id: string; costAed: DecimalString; terms: string | null } | null
  validUntil: Date | null
}

function reasonOf(s: Suggestion): string {
  const e = s.evidence
  switch (s.basis) {
    case 'client_category_band':
      return `client history: ${e.quotes} quotes · won ${e.won} · average ${e.avgPct}%`
    case 'category_band':
      return `category history: ${e.quotes} quotes · won ${e.won} · average ${e.avgPct}%`
    case 'category_default':
      return 'category default'
    default:
      return 'default margin'
  }
}

export function planLines(
  enq: Enq,
  existing: Awaited<ReturnType<typeof openQuotationOf>>,
  s: PricingSettings,
  ctx: {
    currency: string
    fx: FxSnapshot
    rule: RoundingRule | null
    globalPct: DecimalString | null
    history: Awaited<ReturnType<typeof marginHistory>>
    last: Map<string, LastPrice>
    change: PricingChange | null
  }
): LinePlan[] {
  const prev = new Map(existing?.lines.map((l) => [l.enquiryLineId, l]) ?? [])
  return enq.lines.map((l, i): LinePlan => {
    const p = prev.get(l.id)
    const ch = ctx.change
    const mine = ch && 'enquiryLineId' in ch && ch.enquiryLineId === l.id ? ch : null
    const sel = l.selections[0]?.supplierQuoteLine
    const landed = d4(sel?.landedCosts[0]?.landedUnitAed)
    const base = {
      enquiryLineId: l.id,
      position: i + 1,
      lineNo: l.no,
      description: l.description,
      clientPartNo: l.clientPartNo,
      qty: d4(l.qty)!,
      uom: l.uom,
      leadWeeks: sel?.leadTimeDays
        ? toDecimalString(String(Math.ceil(sel.leadTimeDays / 7)), 2)
        : null,
      leadText: sel?.leadTimeText ?? null,
      vatTreatment: (mine?.kind === 'line_vat'
        ? mine.vat
        : (p?.vatTreatment ?? null)) as LinePlan['vatTreatment'],
      expectedBy: l.followBy,
      validUntil: sel?.quote.validUntil ?? null,
    }
    const unpriced = {
      rate: null,
      costUnitAed: null,
      costUnitQuote: null,
      suggestedMarginPct: null,
      marginPct: null,
      markupPct: null,
      marginManual: false,
      marginReason: null,
      roundingApplied: null,
      roundedFrom: null,
      sourceQuoteLineId: null,
      lastPriceToClient: null,
      suggestion: null,
      floorException: false,
      floorReason: null,
      floorApprovedById: null,
      supplier: null,
    }
    const personNotQuoted =
      mine?.kind === 'line_status' ? mine.status === 'not_quoted' : p?.status === 'not_quoted'
    if (NOT_QUOTED.has(l.status) || personNotQuoted)
      return {
        ...base,
        ...unpriced,
        status: 'not_quoted',
        notQuotedReason:
          (mine?.kind === 'line_status' ? mine.reason : null) ??
          p?.notQuotedReason ??
          l.notQuotedReason ??
          (l.regretReason ? REGRET_WORD[l.regretReason] : null) ??
          'no source available',
      }
    if (l.status === 'to_follow' || !sel || !landed)
      return { ...base, ...unpriced, status: 'price_to_follow', notQuotedReason: null }

    const costQuote = toQuoteCurrency(landed, ctx.currency, ctx.fx)
    const lastPrice = l.partId ? (ctx.last.get(l.partId) ?? null) : null
    const suggestion = suggestMargin({
      history: ctx.history,
      clientId: enq.clientId,
      tradeId: l.tradeGroup?.tradeId ?? null,
      lineValueAed: toDecimalString(mul(landed, d4(l.qty)!)),
      globalDefaultPct: s.defaults.marginPct,
      lastPriceToClient: lastPrice,
      landedUnitInLastCurrency: lastPrice && lastPrice.currency === ctx.currency ? costQuote : null,
      floorPct: s.defaults.floorPct,
      hardMinPct: s.defaults.hardMinPct,
    })

    // Which margin: this change, a person's own, the slider, the suggestion.
    let manual = p?.marginManual ?? false
    let margin = manual && p?.marginPct ? d4(p.marginPct)! : (ctx.globalPct ?? suggestion.pct)
    let typedRate: DecimalString | null =
      manual && p?.roundingApplied === 'manual' && p.rate ? d4(p.rate) : null
    if (mine?.kind === 'line_margin') {
      manual = mine.pct !== null
      margin = mine.pct ?? ctx.globalPct ?? suggestion.pct
      typedRate = null
    }
    if (mine?.kind === 'line_rate') {
      manual = true
      typedRate = toDecimalString(mine.rate, 2)
    }
    if (ch?.kind === 'global' && !manual) margin = ch.pct

    let rate: DecimalString
    let applied: string
    let from: DecimalString
    if (typedRate) {
      rate = typedRate
      applied = 'manual'
      from = typedRate
    } else {
      const r = roundSell(sellFromMargin(costQuote, margin), ctx.rule)
      rate = r.value
      applied = r.applied
      from = r.from
    }
    const realMargin = marginOf(rate, costQuote)
    const keepException = p?.floorException && compare(realMargin, String(s.defaults.floorPct)) < 0
    return {
      ...base,
      status: 'priced',
      notQuotedReason: null,
      rate,
      costUnitAed: landed,
      costUnitQuote: costQuote,
      suggestedMarginPct: suggestion.pct,
      marginPct: realMargin,
      markupPct: markupOf(rate, costQuote),
      marginManual: manual,
      marginReason: typedRate
        ? 'rate typed by a person'
        : manual
          ? 'margin set by a person'
          : ctx.globalPct
            ? 'global margin'
            : reasonOf(suggestion),
      roundingApplied: applied,
      roundedFrom: from,
      sourceQuoteLineId: sel.id,
      lastPriceToClient: lastPrice,
      suggestion,
      floorException: !!keepException,
      floorReason: keepException ? (p?.floorReason ?? null) : null,
      floorApprovedById: keepException ? (p?.floorApprovedById ?? null) : null,
      supplier: {
        id: sel.quote.supplierId,
        costAed: toDecimalString(mul(landed, d4(l.qty)!)),
        terms: sel.quote.paymentTerms,
      },
    }
  })
}

export function economics(
  plans: readonly LinePlan[],
  currency: string,
  vat: QuoteVatTreatment,
  fx: FxSnapshot,
  clientTerms: string | null
) {
  const totals = quoteTotals({
    lines: plans.map((p) => ({
      qty: p.qty,
      rate: p.rate,
      status: p.status,
      vatTreatment: p.vatTreatment,
    })),
    currency,
    vatTreatment: vat,
    fxToAed: fx.rates[currency] ?? null,
  })
  const rate = fx.rates[currency] ?? '1'
  let landed: Fixed = 0n
  let sell: Fixed = 0n
  plans.forEach((p, i) => {
    const amount = totals.lines[i]!.amount
    if (p.status !== 'priced' || !amount || !p.costUnitAed) return
    landed = add(landed, mul(p.costUnitAed, p.qty))
    sell = add(sell, mul(amount, rate))
  })
  const has = compare(sell, '0') > 0 && compare(landed, '0') > 0
  const need = cashNeed({
    supplierLines: plans.flatMap((p) => {
      if (!p.supplier) return []
      const a = advanceFromTerms(p.supplier.terms)
      return [
        {
          supplierId: p.supplier.id,
          costAed: p.supplier.costAed,
          advancePct: a.pct,
          advanceDue: a.due,
        },
      ]
    }),
    clientAdvancePct: 0,
    clientPaysDaysAfterDelivery: clientPayDays(clientTerms),
  })
  return {
    totals,
    landedTotalAed: toDecimalString(landed, 2),
    sellTotalAed: toDecimalString(sell, 2),
    grossProfitAed: toDecimalString(sub(sell, landed), 2),
    marginPct: has ? marginOf(sell, landed) : null,
    markupPct: has ? markupOf(sell, landed) : null,
    cashNeed: need,
  }
}

/**
 * Build or reprice the enquiry's draft quotation. `expectedVersion` guards a person's change against an edit made
 * meanwhile (the page reloads on a conflict). Returns the lines below the floor without an exception.
 */
export async function priceQuotation(
  enquiryId: string,
  by: { id: string } | null,
  opts: {
    change?: PricingChange
    expectedVersion?: number
    now?: Date
    /** S23-T03: price a supplementary quotation: that draft, only these enquiry lines. */
    target?: { quotationId: string; lineIds: readonly string[] }
  } = {}
): Promise<PricedResult> {
  const now = opts.now ?? new Date()
  const target = opts.target ?? null
  const [loaded, existing, s] = [
    await loadEnquiry(enquiryId),
    target
      ? await opsDb.quotation.findFirst({
          where: { id: target.quotationId, enquiryId, status: { in: [...OPEN] }, number: null },
          select: quotationSelect,
        })
      : await openQuotationOf(enquiryId),
    await pricingSettings(),
  ]
  if (target && !existing) throw new SafeError('That supplementary draft is no longer open.')
  const enq = target
    ? { ...loaded, lines: loaded.lines.filter((l) => target.lineIds.includes(l.id)) }
    : loaded
  if (!existing) {
    const left = await opsDb.quotation.findFirst({
      where: {
        enquiryId,
        status: { notIn: ['draft', 'awaiting_approval', 'cancelled', 'superseded'] },
      },
      select: { number: true },
    })
    if (left)
      throw new SafeError(
        `${left.number ?? 'A quotation'} has already been approved; changes go in a revision.`
      )
  }
  if (existing && opts.expectedVersion !== undefined && existing.version !== opts.expectedVersion)
    throw new SafeError(
      'This quotation changed while you were editing; the page has the latest prices.'
    )

  const profile = enq.client?.clientProfile ?? null
  const change = opts.change ?? null
  const currency =
    change?.kind === 'currency'
      ? change.currency
      : (existing?.currency ?? profile?.quotingCurrency ?? 'AED')
  const fx: FxSnapshot =
    existing?.fxSnapshot && change?.kind !== 'currency'
      ? (existing.fxSnapshot as unknown as FxSnapshot)
      : await latestSnapshot()
  if (currency !== 'AED' && !fx.rates[currency])
    throw new SafeError(`No ${currency} rate is stored; quote in AED or fetch today’s rates.`)
  const storedRule = existing?.roundingRule as RoundingRule | null | undefined
  const rule =
    change?.kind === 'rounding'
      ? change.rule
      : storedRule !== undefined && storedRule !== null && change?.kind !== 'currency'
        ? storedRule
        : ruleFor(currency, { AED: s.aedRule }, parseClientRounding(profile?.roundingRule))
  const globalPct = change?.kind === 'global' ? change.pct : d4(existing?.globalMarginPct ?? null)
  const vat: QuoteVatTreatment =
    (change?.kind === 'vat' ? change.treatment : undefined) ??
    (existing?.vatTreatment as QuoteVatTreatment | undefined) ??
    (profile?.vatTreatmentDefault as QuoteVatTreatment | null | undefined) ??
    (enq.client?.country && enq.client.country !== 'AE' ? 'export_zero_rated' : 'local_standard')

  const tradeIds = [
    ...new Set(enq.lines.map((l) => l.tradeGroup?.tradeId).filter((x): x is string => !!x)),
  ]
  const partIds = [...new Set(enq.lines.map((l) => l.partId).filter((x): x is string => !!x))]
  const history = await marginHistory(tradeIds, 24, now)
  const prices = await priceHistory(enq.clientId, partIds, existing?.id ?? null)
  const plans = planLines(enq, existing, s, {
    currency,
    fx,
    rule,
    globalPct,
    history,
    last: lastPrices(prices.sameClient),
    change,
  })
  const eco = economics(plans, currency, vat, fx, profile?.paymentTermsText ?? null)
  const belowFloor = plans
    .filter(
      (p) =>
        p.status === 'priced' &&
        p.marginPct &&
        compare(p.marginPct, String(s.defaults.floorPct)) < 0 &&
        !p.floorException
    )
    .map((p) => p.lineNo)

  const header = {
    currency,
    vatTreatment: vat,
    fxRateToAed: fx.rates[currency] ?? '1',
    fxSnapshot: fx as unknown as Prisma.InputJsonValue,
    roundingRule: (rule ?? { step: 0.01 }) as unknown as Prisma.InputJsonValue,
    globalMarginPct: globalPct,
    subtotal: eco.totals.subtotal,
    vatAmount: eco.totals.vat,
    vatAmountAed: eco.totals.vatAed,
    total: eco.totals.total,
    landedTotalAed: eco.landedTotalAed,
    sellTotalAed: eco.sellTotalAed,
    grossProfitAed: eco.grossProfitAed,
    marginPct: eco.marginPct,
    markupPct: eco.markupPct,
    cashNeedAed: eco.cashNeed.aed,
  }

  const out = await opsDb.$transaction(async (tx) => {
    if (by) await setActor(tx, { kind: 'user', id: by.id })
    let id: string
    let version: number
    let created = false
    if (existing) {
      const moved = await tx.quotation.updateMany({
        where: { id: existing.id, version: existing.version },
        data: { ...header, version: { increment: 1 } },
      })
      if (moved.count === 0)
        throw new SafeError(
          'This quotation changed while you were editing; the page has the latest prices.'
        )
      id = existing.id
      version = existing.version + 1
    } else {
      const q = await tx.quotation.create({
        data: {
          ...header,
          enquiryId,
          clientId: enq.clientId,
          attentionId: enq.contactId,
          clientRef: enq.clientRef,
          incoterm: enq.requestedIncoterm,
          incotermPlace: enq.deliveryPoint,
          validityDays: s.validityDays,
          termsPresetId: profile?.termsPresetId ?? null,
          createdById: by?.id ?? null,
        },
        select: { id: true, version: true },
      })
      id = q.id
      version = q.version
      created = true
      // The first draft moves the enquiry on to "Pricing" (S09 state machine; quotes are in once one is priced).
      await walkEnquiryTo(tx, {
        enquiryId,
        to: 'pricing',
        actor: by ? { kind: 'user', id: by.id } : { kind: 'system' },
      })
    }
    await tx.quotationLine.deleteMany({ where: { quotationId: id } })
    await tx.quotationLine.createMany({
      data: plans.map((p, i) => ({
        quotationId: id,
        enquiryLineId: p.enquiryLineId,
        position: p.position,
        lineNo: p.lineNo,
        description: p.description,
        clientPartNo: p.clientPartNo,
        qty: p.qty,
        uom: p.uom,
        rate: p.rate,
        leadWeeks: p.leadWeeks,
        leadText: p.leadText,
        taxPct: eco.totals.lines[i]!.taxPct,
        taxAmount: eco.totals.lines[i]!.taxAmount,
        amount: eco.totals.lines[i]!.amount,
        status: p.status,
        notQuotedReason: p.notQuotedReason,
        expectedBy: p.expectedBy,
        vatTreatment: p.vatTreatment,
        costUnitAed: p.costUnitAed,
        costUnitQuote: p.costUnitQuote,
        suggestedMarginPct: p.suggestedMarginPct,
        marginPct: p.marginPct,
        markupPct: p.markupPct,
        marginManual: p.marginManual,
        marginReason: p.marginReason,
        roundingApplied: p.roundingApplied,
        roundedFrom: p.roundedFrom,
        sourceQuoteLineId: p.sourceQuoteLineId,
        floorException: p.floorException,
        floorReason: p.floorReason,
        floorApprovedById: p.floorApprovedById,
        ...(p.lastPriceToClient
          ? { lastPriceToClient: p.lastPriceToClient as unknown as Prisma.InputJsonValue }
          : {}),
        ...(p.suggestion
          ? {
              suggestionEvidence: {
                basis: p.suggestion.basis,
                ...p.suggestion.evidence,
                valueBand: p.suggestion.valueBand,
                flags: p.suggestion.flags,
              } as unknown as Prisma.InputJsonValue,
            }
          : {}),
      })),
    })
    if (by && change)
      await writeTracked(
        tx,
        {
          actor: { kind: 'user', id: by.id },
          enquiryId,
          subjectType: 'quotation',
          subjectId: id,
          changes: [
            {
              field: `pricing.${change.kind}`,
              before: null,
              after: change,
              kind: 'money',
              sensitive: true,
            },
          ],
          note: 'Pricing changed',
        },
        async () => null
      )
    return { quotationId: id, version, created }
  }, TX_OPTIONS)
  return { ...out, belowFloor }
}

/** The quotation's own fields a person sets on the Quotation tab never pass through here (T03). */
export type { LinePlan }
