import 'server-only'
import { structuredCall } from '@indus/ops-ai'
import { mapQuoteLines, type LineMapping } from '@indus/ops-core'
import { aiLedger } from '../assistant/ai-ledger'
import { assistantTransport } from '../assistant/model'
import type { ActionAi } from '../assistant/types'
import { parseEmail } from '../intake/parse/email'
import { parseBytes, readStoredBytes } from '../intake/parse/index'
import { uomTableOf } from '../intake/units'
import { captureSupplierQuote, type CaptureResult } from './engine/capture'
import type { CaptureSource } from './engine/prechecks'
import type { CaptureContext } from './load'

/**
 * Step 2 of ops.quote.capture (S15-T03): no database. The files are read from Storage, parsed by the S08 readers,
 * captured (capture_supplier_quote@1, spans, code parsing) and mapped to the RFQ's lines by code. The result is
 * plain JSON for the persist step.
 */
export interface CaptureStepOut {
  result: CaptureResult
  /** Per quote, per line: the mapping to an enquiry line and its hints. */
  mappings: LineMapping[][]
}

export function captureAi(enquiryId: string | null): ActionAi {
  return {
    call: (args) =>
      structuredCall({
        ...args,
        ledger: aiLedger,
        transport: assistantTransport(),
        actionId: null,
        enquiryId,
      }),
  }
}

export async function runCaptureStep(
  ctx: CaptureContext,
  deps: { ai?: ActionAi } = {}
): Promise<CaptureStepOut> {
  const sources: CaptureSource[] = []
  for (const f of ctx.files) {
    const bytes = await readStoredBytes({ bucket: f.bucket, path: f.path })
    if (!bytes) continue
    sources.push({
      sourceId: f.storedFileId,
      kind: 'file',
      filename: f.filename,
      doc: await parseBytes(bytes, f.filename),
      bytes,
      sha256: f.sha256,
    })
  }
  if (ctx.messageId && ctx.bodyText)
    sources.push({
      sourceId: ctx.messageId,
      kind: 'body',
      filename: 'Email body',
      doc: parseEmail({
        bodyText: ctx.bodyText,
        bodyTextHash: ctx.bodyTextHash,
        subject: ctx.subject,
      }),
      bytes: null,
      sha256: null,
    })
  const result = await captureSupplierQuote({
    sources,
    freshBody: ctx.freshBody,
    ai: deps.ai ?? captureAi(ctx.rfq?.enquiryId ?? null),
    today: ctx.today,
    anchor: new Date(`${ctx.today}T00:00:00Z`),
    units: ctx.units,
    uomTable: uomTableOf(ctx.units),
    rfqRef: ctx.rfq?.rfqRef ?? null,
    rfqLines: ctx.lines.map((l) => ({
      internalRef: l.internalRef,
      position: l.position,
      partNo: l.partNo,
      description: l.description,
      qty: l.qty,
      uom: l.uom,
    })),
    supplierCountry: ctx.rfq?.supplierCountry ?? null,
    rules: ctx.rules,
  })
  const mappings = result.quotes.map((q) =>
    mapQuoteLines(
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
      { rfqLines: ctx.lines, certificationOffered: q.certification }
    )
  )
  return { result, mappings }
}
