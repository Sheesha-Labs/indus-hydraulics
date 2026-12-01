import 'server-only'
import { MODELS } from '@indus/ops-ai'
import { unsureShareOf, type UomTable } from '@indus/ops-core'
import type { ActionAi } from '../../assistant/types'
import {
  captureReference,
  type CaptureRfqLine,
} from '../../assistant/prompts/capture-supplier-quote.v1'
import { planChunks } from '../../intake/extract'
import { readableText } from '../../intake/parse/email'
import { spanSourceOf } from '../../intake/spans'
import { buildCapture, type CapturedQuote } from './build'
import { precheck, type CaptureSource, type Precheck } from './prechecks'
import { runCapture } from './read'

/**
 * captureSupplierQuote (S15-T01a): one supplier reply (its body and attachments) → captured quotes with printed
 * values, code-parsed values, spans and code confidence. No database: the caller loads the sources and persists
 * the result. Sonnet 5.5 reads; above `escalatePages` pages the read starts on Opus 5.5, and a Sonnet read whose
 * Unsure share is above `escalateUnsurePct` is read once more, whole, on Opus 5.5.
 */
export const CAPTURE_MODEL = MODELS.sonnet
export const CAPTURE_ESCALATION_MODEL = MODELS.opus

export interface CaptureRules {
  escalatePages: number
  escalateUnsurePct: number
}

export interface CaptureInput {
  sources: readonly CaptureSource[]
  /** The fresh part of the body (quoted history removed), for the portal-link check. */
  freshBody: string | null
  ai: ActionAi
  today: string
  anchor: Date
  units: ReadonlyArray<{ code: string; label: string; aliases: string[] }>
  uomTable: UomTable
  rfqRef: string | null
  rfqLines: readonly CaptureRfqLine[]
  supplierCountry: string | null
  rules: CaptureRules
  /** The eval pins a model; the action never does. */
  model?: string
}

export interface CaptureResult {
  prechecks: Precheck[]
  quotes: CapturedQuote[]
  /** The sources read, in the order `sourceIndex` points into. */
  sources: Array<Pick<CaptureSource, 'sourceId' | 'kind' | 'filename' | 'sha256'>>
  model: string | null
  escalated: 'pages' | 'unsure_share' | null
  costUsd: string
  callIds: string[]
  failure: { reason: string; detail: string } | null
}

function addUsd(a: string, b: string): string {
  return (Number(a) + Number(b)).toFixed(6)
}

const HEADER_KEYS = [
  'supplierQuoteNo',
  'quoteDate',
  'currencyPrinted',
  'currency',
  'incoterm',
  'incotermPlace',
  'validityPrinted',
  'validityDays',
  'validUntil',
  'payment',
  'origin',
  'certification',
  'packingText',
  'packingIncluded',
  'freightText',
  'freightIncluded',
  'moqText',
] as const

/**
 * Terms written in the body ("prices are EXW, valid 30 days") beside a quotation in an attachment: a body quote
 * with no lines fills the attachment quote's empty terms, spans included. A body quote with lines stays its own.
 */
export function mergeBodyTerms(quotes: CapturedQuote[], bodyIndex: number | null): CapturedQuote[] {
  if (bodyIndex === null) return quotes
  const fromBody = quotes.filter((q) => q.sourceIndex === bodyIndex && !q.lines.length)
  const target = quotes.find((q) => q.sourceIndex !== bodyIndex && q.lines.length)
  if (!fromBody.length || !target) return quotes
  for (const b of fromBody) {
    for (const k of HEADER_KEYS) {
      if (target[k] === null && b[k] !== null)
        (target as unknown as Record<string, unknown>)[k] = b[k]
    }
    for (const [f, i] of Object.entries(b.headerSpanIdx)) {
      const field = f as keyof CapturedQuote['headerSpanIdx']
      if (target.headerSpanIdx[field] !== undefined || i === undefined) continue
      target.spans.push(b.spans[i]!)
      target.headerSpanIdx[field] = target.spans.length - 1
    }
    if (target.currency) target.hints = target.hints.filter((h) => h.kind !== 'currency_unclear')
  }
  return quotes.filter((q) => !fromBody.includes(q))
}

async function readAll(input: CaptureInput, readable: readonly CaptureSource[], model: string) {
  let cost = '0.000000'
  const callIds: string[] = []
  const quotes: CapturedQuote[] = []
  const reference = captureReference(input.units)
  for (const [i, s] of readable.entries()) {
    const chunks = await planChunks(s.doc, s.bytes)
    if (!chunks.length) continue
    const r = await runCapture({
      chunks,
      ai: input.ai,
      model,
      today: input.today,
      reference,
      rfqRef: input.rfqRef,
      rfqLines: input.rfqLines,
    })
    cost = addUsd(cost, r.costUsd)
    callIds.push(...r.callIds)
    if (!r.ok) return { ok: false as const, reason: r.reason, detail: r.detail, cost, callIds }
    quotes.push(
      ...buildCapture(r.out, {
        source: spanSourceOf(s.doc, s.sourceId),
        sourceIndex: i,
        anchor: input.anchor,
        supplierCountry: input.supplierCountry,
        units: input.uomTable,
      })
    )
  }
  const bodyIndex = readable.findIndex((s) => s.kind === 'body')
  return {
    ok: true as const,
    quotes: mergeBodyTerms(quotes, bodyIndex >= 0 ? bodyIndex : null),
    cost,
    callIds,
  }
}

/** A body is worth reading when its own text (quoted history removed) holds a number. */
function bodyWorthReading(s: CaptureSource): boolean {
  if (s.doc.kind !== 'email') return false
  return readableText(s.doc).some((p) => /\d/.test(p.text))
}

export async function captureSupplierQuote(input: CaptureInput): Promise<CaptureResult> {
  const pre = precheck(input.sources, input.freshBody)
  const readable = pre.readable.filter((s) => s.kind === 'file' || bodyWorthReading(s))
  const sources = readable.map((s) => ({
    sourceId: s.sourceId,
    kind: s.kind,
    filename: s.filename,
    sha256: s.sha256,
  }))
  const base = { prechecks: pre.blocked, sources }
  // Nothing worth a model call: only a locked file, a portal link or a body with no figures.
  if (!readable.length || pre.blocked.some((b) => b.kind === 'portal_link'))
    return {
      ...base,
      quotes: [],
      model: null,
      escalated: null,
      costUsd: '0.000000',
      callIds: [],
      failure: null,
    }

  const first =
    input.model ??
    (pre.pages > input.rules.escalatePages ? CAPTURE_ESCALATION_MODEL : CAPTURE_MODEL)
  let escalated: CaptureResult['escalated'] =
    !input.model && first === CAPTURE_ESCALATION_MODEL ? 'pages' : null
  const run1 = await readAll(input, readable, first)
  if (!run1.ok)
    return {
      ...base,
      quotes: [],
      model: first,
      escalated,
      costUsd: run1.cost,
      callIds: run1.callIds,
      failure: { reason: run1.reason, detail: run1.detail },
    }
  let final = { quotes: run1.quotes, model: first }
  let cost = run1.cost
  const callIds = [...run1.callIds]
  if (!input.model && first === CAPTURE_MODEL) {
    const share = unsureShareOf(run1.quotes.flatMap((q) => q.lines.map((l) => l.confidence)))
    if (share * 100 > input.rules.escalateUnsurePct) {
      const run2 = await readAll(input, readable, CAPTURE_ESCALATION_MODEL)
      cost = addUsd(cost, run2.cost)
      callIds.push(...run2.callIds)
      if (run2.ok) {
        final = { quotes: run2.quotes, model: CAPTURE_ESCALATION_MODEL }
        escalated = 'unsure_share'
      }
    }
  }
  return {
    ...base,
    quotes: final.quotes,
    model: final.model,
    escalated,
    costUsd: cost,
    callIds,
    failure: null,
  }
}
