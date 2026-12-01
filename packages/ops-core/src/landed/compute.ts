import {
  add,
  compare,
  div,
  mul,
  parseDecimal,
  round,
  sub,
  toDecimalString,
  type DecimalString,
  type Fixed,
} from '../money/decimal'
import { allocateFreight, cardFor } from './freight'
import type {
  ComponentOverride,
  FreightMode,
  LandedComponentResult,
  LandedFallbacks,
  LandedInput,
  LandedKind,
  LandedResult,
  LandedWarning,
  LessonAssumption,
} from './types'

/**
 * computeLanded (S16-T01). Every component takes the first that exists: a person's override, then data (a rate
 * card, an HS duty rate, a policy rate, TT history, an inspection plan), then the fallback percentage of the
 * converted price, labelled "Default n%". Components stay at 4 dp; the landed unit is rounded once, to 2 dp, so
 * board 107 reconciles (USD 2,915.00 × 3.6725 = AED 10,705.34).
 */

const HUNDRED = parseDecimal('100')
const ZERO: Fixed = 0n

/** Freight to the destination is in the supplier's price from CFR on. */
const FREIGHT_INCLUDED = new Set(['CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP'])
/** The seller insures (CIF, CIP) or carries the risk to the destination (D terms). */
const INSURANCE_INCLUDED = new Set(['CIF', 'CIP', 'DAP', 'DPU', 'DDP'])
const KNOWN_TERMS = new Set(['EXW', 'FCA', 'FAS', 'FOB', ...FREIGHT_INCLUDED])

const MODE_WORD: Record<FreightMode, string> = {
  sea_lcl: 'sea LCL',
  sea_fcl: 'sea FCL',
  air_consolidation: 'air',
  air_express: 'air express',
  road: 'road',
  courier: 'courier',
  client_collection: 'client collects',
}

export const pctOf = (base: Fixed, pct: DecimalString): Fixed => div(mul(base, pct), HUNDRED)

/** "4.0000" → "4", "0.50" → "0.5". */
export function trimPct(p: DecimalString): string {
  return p.includes('.') ? p.replace(/0+$/, '').replace(/\.$/, '') : p
}

/** sell = landed / (1 − margin%), 2 dp (C38). S17's pricing re-exports it. */
export function sellAt(landed: DecimalString, marginPct: DecimalString): DecimalString {
  const keep = sub(HUNDRED, marginPct)
  if (compare(keep, ZERO) <= 0) throw new RangeError('margin must be below 100%')
  return toDecimalString(round(div(mul(landed, HUNDRED), keep), 2), 2)
}

function lessonMode(
  lessons: readonly LessonAssumption[] | undefined,
  leadWeeks: number | null | undefined
): LessonAssumption | null {
  for (const l of lessons ?? []) {
    if (!l.freightMode) continue
    const under = l.whenLeadWeeksUnder
    const over = l.whenLeadWeeksOver
    if (under !== undefined && !(leadWeeks != null && leadWeeks < under)) continue
    if (over !== undefined && !(leadWeeks != null && leadWeeks > over)) continue
    return l
  }
  return null
}

export function computeLanded(input: LandedInput, fallbacks: LandedFallbacks): LandedResult {
  const warnings = new Set<LandedWarning>()
  const term = input.incoterm?.trim().toUpperCase() || null
  if (!term || !KNOWN_TERMS.has(term)) warnings.add('incoterm_unknown')
  if (input.fxStale) warnings.add('fx_stale')

  const converted = mul(input.supplierUnitPrice, input.fxRateToAed)
  const overrides = new Map<LandedKind, ComponentOverride>(
    (input.overrides ?? []).map((o) => [o.kind, o])
  )
  const out: LandedComponentResult[] = []
  const push = (c: Omit<LandedComponentResult, 'amountAed'> & { amount: Fixed }) => {
    const { amount, ...rest } = c
    out.push({ ...rest, amountAed: toDecimalString(amount) })
    return amount
  }
  const fallback = (kind: LandedKind, pct: DecimalString) =>
    push({
      kind,
      basis: 'default_pct',
      amount: pctOf(converted, pct),
      pct: trimPct(pct),
      sourceText: `Default ${trimPct(pct)}%`,
    })
  const override = (kind: LandedKind): Fixed | null => {
    const o = overrides.get(kind)
    if (!o) return null
    return push({
      kind,
      basis: 'override',
      amount: parseDecimal(o.amountAed),
      sourceText: `Override · ${o.by} · ${o.reason}`,
      overriddenBy: o.by,
      ...(o.byId ? { overriddenById: o.byId } : {}),
      overrideReason: o.reason,
    })
  }

  // Freight.
  const lesson = lessonMode(input.lessons, input.leadWeeks)
  const mode: FreightMode = lesson?.freightMode ?? input.freight?.mode ?? 'sea_lcl'
  let freight = override('freight')
  if (freight === null) {
    if (term && FREIGHT_INCLUDED.has(term)) {
      warnings.add('incoterm_includes_freight')
      freight = push({
        kind: 'freight',
        basis: 'data',
        amount: ZERO,
        sourceText: `Included in supplier price (${term})`,
      })
    } else {
      const card = cardFor(input.freight?.rateCards, mode)
      const self = {
        key: 'self',
        qty: input.qty,
        weightKgPerUnit: input.weightKgPerUnit ?? null,
        volumeCbmPerUnit: input.volumeCbmPerUnit ?? null,
      }
      const peers = input.freight?.peers?.length ? input.freight.peers : [self]
      const share = card ? allocateFreight(peers, card)?.find((a) => a.key === 'self') : undefined
      if (card && share) {
        const route = [input.freight?.origin, input.freight?.destination]
          .filter(Boolean)
          .join(' → ')
        const kg = input.weightKgPerUnit ? `${trimPct(input.weightKgPerUnit)} kg/unit` : null
        const parts = [route || null, MODE_WORD[mode], kg, card.label].filter(Boolean)
        const lessonNote = lesson ? `; Lesson: ${lesson.text}` : ''
        freight = push({
          kind: 'freight',
          basis: 'data',
          amount: parseDecimal(share.perUnitAed),
          sourceText: `${parts.join(', ')}${peers.length > 1 ? `, shared across ${peers.length} lines` : ''}${lessonNote}`,
          rateCardId: card.id,
          ...(lesson ? { lessonId: lesson.lessonId } : {}),
        })
      } else {
        warnings.add('missing_freight_data')
        freight = fallback('freight', fallbacks.freightPct)
        if (lesson) {
          const last = out[out.length - 1]!
          last.sourceText += `; Lesson: ${lesson.text} (no ${MODE_WORD[mode]} rate card)`
          last.lessonId = lesson.lessonId
        }
      }
    }
  }

  // Insurance on CIF value.
  let insurance = override('insurance')
  if (insurance === null) {
    if ((term && INSURANCE_INCLUDED.has(term)) || input.insurance?.includedBySupplier)
      insurance = push({
        kind: 'insurance',
        basis: 'data',
        amount: ZERO,
        sourceText: 'Included in supplier price',
      })
    else if (input.insurance?.pct)
      insurance = push({
        kind: 'insurance',
        basis: 'data',
        amount: pctOf(add(converted, freight), input.insurance.pct),
        pct: trimPct(input.insurance.pct),
        sourceText:
          input.insurance.sourceText ?? `${trimPct(input.insurance.pct)}% of CIF, policy rate`,
      })
    else insurance = fallback('insurance', fallbacks.insurancePct)
  }

  // Duty on the converted goods value: board 149 (HS 8481.80, 5% → AED 323 on AED 6,449) reconciles that way.
  if (override('duty') === null) {
    if (term === 'DDP')
      push({
        kind: 'duty',
        basis: 'data',
        amount: ZERO,
        sourceText: 'Included in supplier price (DDP)',
      })
    else if (input.hsCode && input.dutyPct)
      push({
        kind: 'duty',
        basis: 'data',
        amount: pctOf(converted, input.dutyPct),
        pct: trimPct(input.dutyPct),
        sourceText: `HS ${input.hsCode}, ${trimPct(input.dutyPct)}% GCC tariff`,
      })
    else {
      warnings.add('missing_hs_code')
      fallback('duty', fallbacks.dutyPct)
    }
  }

  // Bank charges.
  if (override('bank_charges') === null) {
    if (input.bank)
      push({
        kind: 'bank_charges',
        basis: 'data',
        amount: parseDecimal(input.bank.perUnitAed),
        sourceText: input.bank.sourceText,
      })
    else fallback('bank_charges', fallbacks.bankPct)
  }

  // Inspection, packing, other: data or an override; no fallback.
  if (override('inspection') === null && input.inspection && input.inspection.unitsPerVisit > 0)
    push({
      kind: 'inspection',
      basis: 'data',
      amount: div(input.inspection.perVisitAed, String(input.inspection.unitsPerVisit)),
      sourceText:
        input.inspection.sourceText ??
        `AED ${trimPct(input.inspection.perVisitAed)} per visit / ${input.inspection.unitsPerVisit} units`,
    })
  if (override('packing') === null && input.packing)
    push({
      kind: 'packing',
      basis: 'data',
      amount: parseDecimal(input.packing.aed),
      sourceText: input.packing.source,
    })
  if (override('other') === null)
    for (const o of input.other ?? [])
      push({ kind: 'other', basis: 'data', amount: parseDecimal(o.aed), sourceText: o.source })

  // MOQ waste: units bought beyond the need, spread over the ones we sell.
  let moqWaste = ZERO
  if (input.moq && compare(input.moq, input.qty) > 0) {
    warnings.add('moq_above_qty')
    moqWaste = mul(sub(input.moq, input.qty), converted)
    push({
      kind: 'other',
      basis: 'data',
      amount: div(moqWaste, input.qty),
      sourceText: `MOQ waste (MOQ ${trimPct(input.moq)}, need ${trimPct(input.qty)})`,
    })
  }

  const sum = out.reduce((s, c) => add(s, c.amountAed), converted)
  const landedUnit = round(sum, 2)
  return {
    convertedUnitAed: toDecimalString(converted),
    components: out,
    landedUnitAed: toDecimalString(landedUnit, 2),
    landedUnitQuote: input.quotationFxToAed
      ? toDecimalString(round(div(sum, input.quotationFxToAed), 2), 2)
      : null,
    landedLineAed: toDecimalString(round(mul(landedUnit, input.qty), 2), 2),
    moqWasteAed: toDecimalString(round(moqWaste, 2), 2),
    freightMode: term && FREIGHT_INCLUDED.has(term) ? null : mode,
    warnings: [...warnings],
  }
}

/** Stable JSON of the inputs that decide a landed row: the server hashes it to skip unchanged recomputes. */
export function landedInputsKey(input: LandedInput, fallbacks: LandedFallbacks): string {
  const sortKeys = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sortKeys)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v as Record<string, unknown>)
              .sort()
              .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
              .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])])
          )
        : v
  return JSON.stringify(sortKeys({ input, fallbacks }))
}
