import { mapQuoteLines, partNoNorm, type RfqLineRef } from '@indus/ops-core'
import { OPS_BUCKETS } from '../../src/server/storage/buckets'
import { getStorage } from '../../src/server/storage/storage'
import type { ActionAi } from '../../src/server/assistant/types'
import { parseEmail } from '../../src/server/intake/parse/email'
import { parseBytes } from '../../src/server/intake/parse/index'
import { uomTableOf } from '../../src/server/intake/units'
import { captureSupplierQuote } from '../../src/server/quotes/engine/capture'
import type { CaptureSource } from '../../src/server/quotes/engine/prechecks'
import { buildCases, type CaptureCase } from './cases'
import { render } from './fixtures/build'
import { scoreCapture, type CaptureCaseResult, type PredictedQuote } from './scorer'

/**
 * The capture suite (S15-T01b): every case rendered to its file, read by the same engine the action uses
 * (prechecks, S08 readers and chunks, capture_supplier_quote@1, spans, code parsing, escalation) and mapped by the
 * same rules (mapQuoteLines). `--model` pins one model for the run; without it the route decides (Sonnet, Opus on
 * escalation). The golden set (real replies, private bucket) runs with --set golden.
 *
 *   bun run --filter @indus/ops eval -- --suite capture [--model claude-sonnet-5-5|claude-opus-5-5] [--limit n]
 */
export const EVAL_UNITS = [
  { code: 'EA', label: 'Each', aliases: ['NOS', 'NO', 'PCS', 'PC', 'PIECE', 'PIECES', 'EACH'] },
  { code: 'M', label: 'Metre', aliases: ['MTR', 'MTRS', 'METRE', 'METER', 'METERS', 'MTS'] },
  { code: 'SET', label: 'Set', aliases: ['SETS', 'KIT', 'KITS'] },
  { code: 'REEL', label: 'Reel', aliases: ['REELS', 'COIL', 'ROLL'] },
]
const RULES = { escalatePages: 15, escalateUnsurePct: 20 }

interface GoldenCase extends Omit<CaptureCase, 'text' | 'format' | 'variant'> {
  body: string
  /** A file in the ops-evals bucket (capture/golden-v1/…), when the quote came as an attachment. */
  fileKey?: string
  filename?: string
}

async function goldenCases(): Promise<GoldenCase[]> {
  if (process.env.OPS_EVALS_BUCKET_READ !== '1')
    throw new Error('Set OPS_EVALS_BUCKET_READ=1 to read the private golden set (local runs only)')
  const stream = await getStorage().openRead(OPS_BUCKETS.evals, 'capture/golden-v1/cases.jsonl')
  if (!stream) throw new Error('No capture/golden-v1/cases.jsonl in the ops-evals bucket yet')
  return (await new Response(stream).text())
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as GoldenCase)
}

async function sourcesOf(
  c: { id: string; subject: string },
  body: string,
  file: { filename: string; bytes: Uint8Array } | null
): Promise<CaptureSource[]> {
  const out: CaptureSource[] = []
  if (file)
    out.push({
      sourceId: `00000000-0000-0000-0000-${'f'.repeat(12)}`,
      kind: 'file',
      filename: file.filename,
      doc: await parseBytes(file.bytes, file.filename),
      bytes: file.bytes,
      sha256: null,
    })
  out.push({
    sourceId: `00000000-0000-0000-0000-${'b'.repeat(12)}`,
    kind: 'body',
    filename: 'Email body',
    doc: parseEmail({ bodyText: body, bodyTextHash: null, subject: c.subject }),
    bytes: null,
    sha256: null,
  })
  return out
}

async function runOne(
  c: Pick<CaptureCase, 'id' | 'subject' | 'rfqRef' | 'rfqLines' | 'supplierCountry' | 'expect'>,
  sources: CaptureSource[],
  body: string,
  ai: ActionAi,
  model: string | undefined
): Promise<CaptureCaseResult> {
  const r = await captureSupplierQuote({
    sources,
    freshBody: body,
    ai,
    today: 'Wednesday, 18 November 2026',
    anchor: new Date('2026-11-18T00:00:00Z'),
    units: EVAL_UNITS,
    uomTable: uomTableOf(EVAL_UNITS),
    rfqRef: c.rfqRef,
    rfqLines: c.rfqLines.map((l) => ({
      internalRef: l.internalRef,
      position: l.position,
      partNo: l.partNo,
      description: l.description,
      qty: l.qty,
      uom: l.uom,
    })),
    supplierCountry: c.supplierCountry,
    rules: RULES,
    ...(model ? { model } : {}),
  })
  if (r.failure) console.log(`  ${c.id}: ${r.failure.reason} ${r.failure.detail}`)
  const refs: RfqLineRef[] = c.rfqLines.map((l) => ({ ...l }))
  const predicted: PredictedQuote[] = r.quotes.map((q) => {
    const maps = mapQuoteLines(
      q.lines.map((l) => ({
        supplierItemNo: l.supplierItemNo,
        offeredPartNo: l.offeredPartNo,
        offeredMake: l.offeredMake,
        description: l.description,
        lineState: l.lineState,
        qty: l.qty,
        uom: l.uom,
        priceBasis: l.priceBasis,
        basisQty: l.basisQty,
        unitPriceReading: l.unitPriceReading,
        conditions: l.conditions,
        mapsTo: l.mapsTo,
      })),
      { rfqLines: refs, certificationOffered: q.certification }
    )
    return {
      currency: q.currency,
      lines: q.lines.map((l, i) => ({
        partNo: l.offeredPartNo ?? matchByText(l.description, c.rfqLines),
        unitPrice: l.unitPrice,
        qty: l.qty,
        mapsTo: maps[i]!.enquiryLineId,
        confidence: l.confidence,
      })),
    }
  })
  return { id: c.id, expect: c.expect, predicted, model: r.model, costUsd: r.costUsd }
}

/** A line printed without a part number still scores against the case's own part numbers. */
function matchByText(desc: string | null, lines: CaptureCase['rfqLines']): string | null {
  const d = partNoNorm(desc)
  return lines.find((l) => d.includes(partNoNorm(l.partNo)))?.partNo ?? null
}

export async function runCaptureSuite(args: {
  ai: ActionAi
  model: string | undefined
  set: 'synthetic' | 'golden'
  limit?: number
  only?: string
}) {
  const results: CaptureCaseResult[] = []
  if (args.set === 'golden') {
    for (const g of (await goldenCases()).slice(0, args.limit)) {
      let file: { filename: string; bytes: Uint8Array } | null = null
      if (g.fileKey) {
        const s = await getStorage().openRead(OPS_BUCKETS.evals, g.fileKey)
        if (s)
          file = {
            filename: g.filename ?? 'quotation',
            bytes: new Uint8Array(await new Response(s).arrayBuffer()),
          }
      }
      results.push(await runOne(g, await sourcesOf(g, g.body, file), g.body, args.ai, args.model))
    }
  } else {
    const cases = buildCases()
      .filter((c) => !args.only || c.id.startsWith(args.only))
      .slice(0, args.limit)
    for (const c of cases) {
      const f = await render(c)
      const file = f.bytes ? { filename: f.filename, bytes: f.bytes } : null
      results.push(await runOne(c, await sourcesOf(c, f.body, file), f.body, args.ai, args.model))
    }
  }
  return { score: scoreCapture(results), results }
}
