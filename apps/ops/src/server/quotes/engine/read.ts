import 'server-only'
import type { SystemPart } from '@indus/ops-ai'
import type { ActionAi } from '../../assistant/types'
import {
  captureApiSchema,
  captureUser,
  fromApi,
  PROMPT_VERSION,
  SYSTEM_PARTS,
  type CaptureOutput,
  type CaptureRfqLine,
  type CapturedQuoteRaw,
} from '../../assistant/prompts/capture-supplier-quote.v1'
import { splitChunk, type Chunk } from '../../intake/extract'

/**
 * Model side of #17 (S15-T01a). No database: the chunks of one source document go in (the S08 chunk plan: PDFs
 * over 40 pages or 20 MB in 20-page chunks with a 1-page overlap, sheets over 2,000 rows by 500), three at a time;
 * the quotes come out with chunk pages mapped back to the document. A chunk that overflows is split once more.
 */
const CONCURRENCY = 3

export type CaptureRead =
  | { ok: true; out: CaptureOutput; model: string; costUsd: string; callIds: string[] }
  | { ok: false; reason: string; detail: string; costUsd: string; callIds: string[] }

function addUsd(a: string, b: string): string {
  return (Number(a) + Number(b)).toFixed(6)
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (t: T) => Promise<R>) {
  const out = new Array<R>(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i]!)
      }
    })
  )
  return out
}

const sameLine = (a: CapturedQuoteRaw['lines'][number], b: CapturedQuoteRaw['lines'][number]) =>
  (a.printedPartNo ?? '') === (b.printedPartNo ?? '') &&
  (a.unitPricePrinted ?? '') === (b.unitPricePrinted ?? '') &&
  (a.qtyPrinted ?? '') === (b.qtyPrinted ?? '')

/**
 * Chunk results in order → one output. A quote continued on the next chunk (same quote number, or no number on
 * either side) gets the later lines appended and its empty terms filled; a line repeated on an overlap page is
 * dropped.
 */
export function mergeCaptureChunks(
  results: ReadonlyArray<{ out: CaptureOutput; pages: number[] | null }>
): CaptureOutput {
  const quotes: CapturedQuoteRaw[] = []
  const doubts: CaptureOutput['doubts'] = []
  for (const r of results) {
    const map = (p: number | null) => (p === null || !r.pages ? p : (r.pages[p - 1] ?? p))
    doubts.push(...r.out.doubts)
    for (const q0 of r.out.quotes) {
      const q: CapturedQuoteRaw = {
        ...q0,
        evidence: q0.evidence.map((e) => ({ ...e, page: map(e.page) })),
        lines: q0.lines.map((l) => ({
          ...l,
          evidence: l.evidence.map((e) => ({ ...e, page: map(e.page) })),
        })),
      }
      const into = quotes.find(
        (x) =>
          (x.supplierQuoteNo ?? '') === (q.supplierQuoteNo ?? '') &&
          (!x.currencyPrinted || !q.currencyPrinted || x.currencyPrinted === q.currencyPrinted)
      )
      if (!into) {
        quotes.push(q)
        continue
      }
      for (const k of [
        'date',
        'currencyPrinted',
        'incoterm',
        'place',
        'validityPrinted',
        'payment',
        'origin',
        'certification',
        'packing',
        'freight',
        'moq',
        'totalPrinted',
      ] as const)
        if (!into[k] && q[k]) into[k] = q[k]
      into.evidence.push(
        ...q.evidence.filter((e) => !into.evidence.some((x) => x.field === e.field))
      )
      for (const l of q.lines) if (!into.lines.some((x) => sameLine(x, l))) into.lines.push(l)
    }
  }
  return { quotes, doubts }
}

export async function runCapture(args: {
  chunks: readonly Chunk[]
  ai: ActionAi
  model: string
  today: string
  reference: SystemPart
  rfqRef: string | null
  rfqLines: readonly CaptureRfqLine[]
}): Promise<CaptureRead> {
  let cost = '0.000000'
  const callIds: string[] = []
  type Part = { out: CaptureOutput; pages: number[] | null }
  type Read = Part[] | { ok: false; reason: string; detail: string }

  const read = async (chunk: Chunk, depth: number): Promise<Read> => {
    const r = await args.ai.call({
      route: 'extract',
      model: args.model,
      effort: 'medium',
      system: [...SYSTEM_PARTS, args.reference],
      user: captureUser({
        today: args.today,
        describe: chunk.describe,
        text: chunk.text,
        rfqRef: args.rfqRef,
        rfqLines: args.rfqLines,
      }),
      attachments: chunk.attachments,
      zod: captureApiSchema,
      maxTokens: 16_000,
      promptVersion: PROMPT_VERSION,
    })
    cost = addUsd(cost, r.costUsd)
    callIds.push(...r.callIds)
    if (r.ok) return [{ out: fromApi(r.value), pages: chunk.pages }]
    if (r.reason === 'max_tokens' && depth < 3) {
      const halves = await splitChunk(chunk)
      if (halves) {
        const parts = await Promise.all(halves.map((h) => read(h, depth + 1)))
        const bad = parts.find((p) => !Array.isArray(p))
        if (bad && !Array.isArray(bad)) return bad
        return parts.flat() as Part[]
      }
    }
    return { ok: false, reason: r.reason, detail: r.detail }
  }

  const results = await mapLimit(args.chunks, CONCURRENCY, (c) => read(c, 0))
  const failed = results.find((x) => !Array.isArray(x))
  if (failed && !Array.isArray(failed))
    return { ok: false, reason: failed.reason, detail: failed.detail, costUsd: cost, callIds }
  return {
    ok: true,
    out: mergeCaptureChunks((results as Part[][]).flat()),
    model: args.model,
    costUsd: cost,
    callIds,
  }
}
