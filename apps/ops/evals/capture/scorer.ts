import { partNoNorm } from '@indus/ops-core'
import type { CaptureCase } from './cases'

/**
 * Capture eval scorer (S15-T01b, 08 §2.11). Over EMITTED lines (a parsed unit price written): unit price exact and
 * currency exact, bar 99 % each; silent currency guesses (a currency emitted where none is printed), bar 0. Reported
 * only: quantity exact, mapping accuracy, the Unsure rate, cost and the model used.
 */
export interface PredictedLine {
  partNo: string | null
  unitPrice: string | null
  qty: string | null
  mapsTo: string | null
  confidence: 'sure' | 'likely' | 'unsure'
}

export interface PredictedQuote {
  currency: string | null
  lines: PredictedLine[]
}

export interface CaptureCaseResult {
  id: string
  expect: CaptureCase['expect']
  predicted: PredictedQuote[]
  model: string | null
  costUsd: string
}

export interface CaptureScore {
  cases: number
  emittedLines: number
  unitPriceExact: number
  currencyExact: number
  silentCurrencyGuesses: number
  qtyExact: number
  mappingAccuracy: number
  unsureRate: number
  costUsd: string
  costPerQuote: string
  models: Record<string, number>
  failures: Array<{ id: string; what: string }>
  passes: boolean
}

const same = (a: string | null, b: string | null) =>
  a === null || b === null ? a === b : Number(a) === Number(b)

export function scoreCapture(results: readonly CaptureCaseResult[]): CaptureScore {
  let emitted = 0
  let priceOk = 0
  let ccyOk = 0
  let guesses = 0
  let qtyN = 0
  let qtyOk = 0
  let mapN = 0
  let mapOk = 0
  let lines = 0
  let unsure = 0
  let cost = 0
  let quotes = 0
  const models: Record<string, number> = {}
  const failures: CaptureScore['failures'] = []
  for (const r of results) {
    cost += Number(r.costUsd)
    if (r.model) models[r.model] = (models[r.model] ?? 0) + 1
    const exp = r.expect.flatMap((q) => q.lines.map((l) => ({ ...l, currency: q.currency })))
    for (const q of r.predicted) {
      quotes++
      for (const l of q.lines) {
        lines++
        if (l.confidence === 'unsure') unsure++
        const e = exp.find((x) => partNoNorm(x.partNo) === partNoNorm(l.partNo))
        if (l.unitPrice !== null) {
          emitted++
          if (e && e.unitPrice !== null && same(e.unitPrice, l.unitPrice)) priceOk++
          else
            failures.push({
              id: r.id,
              what: `price ${l.partNo}: ${l.unitPrice} vs ${e?.unitPrice ?? 'none'}`,
            })
          if (e && q.currency === e.currency) ccyOk++
          else
            failures.push({
              id: r.id,
              what: `currency ${l.partNo}: ${q.currency} vs ${e?.currency ?? 'none'}`,
            })
          if (q.currency && e && e.currency === null) {
            guesses++
            failures.push({ id: r.id, what: `silent currency guess ${q.currency}` })
          }
        }
        if (e && e.qty !== null) {
          qtyN++
          if (same(e.qty, l.qty)) qtyOk++
        }
        if (e) {
          mapN++
          if (e.mapsTo === l.mapsTo) mapOk++
          else failures.push({ id: r.id, what: `map ${l.partNo}: ${l.mapsTo} vs ${e.mapsTo}` })
        }
      }
    }
  }
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 10_000) / 100 : 100)
  const score = {
    cases: results.length,
    emittedLines: emitted,
    unitPriceExact: pct(priceOk, emitted),
    currencyExact: pct(ccyOk, emitted),
    silentCurrencyGuesses: guesses,
    qtyExact: pct(qtyOk, qtyN),
    mappingAccuracy: pct(mapOk, mapN),
    unsureRate: pct(unsure, lines),
    costUsd: cost.toFixed(6),
    costPerQuote: quotes ? (cost / quotes).toFixed(6) : '0.000000',
    models,
    failures,
  }
  return {
    ...score,
    passes: score.unitPriceExact >= 99 && score.currencyExact >= 99 && guesses === 0,
  }
}
