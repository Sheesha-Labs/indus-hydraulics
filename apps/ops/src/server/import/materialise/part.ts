import 'server-only'
import { Prisma } from '@indus/ops-db'
import { partNoNorm, priceReadings } from '@indus/ops-core'
import { SafeError } from '../../../lib/safe-message'
import { registerMaterialiser } from '../candidates'
import type { MaterialisedRecord, Tx } from '../types'
import { companyFor } from './shared'

/**
 * Accepting a price (board 120, S20-T06, ADR-12). The part number becomes a Part (or the existing one with the same
 * normalised number) with the printed number as an alias. A supplier's price becomes a historic, confirmed
 * SupplierQuoteLine under a SupplierQuote with the import's origin and the FX locked at the dated CBUAE rate used,
 * when its supplier and enquiry were accepted; otherwise the part alone is recorded and the price stays on the review
 * list. Indus's quoted prices are already on the imported quotation lines: price history is derived, never stored on
 * the part. A flagged value is accepted only with a chosen reading (decimal, per set); the printed string is kept and
 * no price is ever typed.
 */
type Payload = {
  norm: string
  partNumber: string
  description?: string
  kind: 'supplier' | 'indus'
  currency?: string | null
  printed: string
  value?: string | null
  date?: string | null
  fxRate?: string | null
  from: string
}

async function partFor(
  tx: Tx,
  partNumber: string,
  description?: string
): Promise<{ id: string; created: boolean }> {
  const norm = partNoNorm(partNumber)
  const found = await tx.part.findFirst({ where: { partNoNorm: norm }, select: { id: true } })
  if (found) return { id: found.id, created: false }
  const part = await tx.part.create({
    data: {
      partNo: partNumber.trim().slice(0, 120),
      partNoNorm: norm,
      ...(description ? { description: description.slice(0, 500) } : {}),
    },
    select: { id: true },
  })
  return { id: part.id, created: true }
}

registerMaterialiser('part', async (tx, c, ctx) => {
  const p = c.payload as unknown as Payload
  const flags = await tx.importCandidate.findUnique({
    where: { id: c.id },
    select: { flags: true },
  })
  const ask = ((flags?.flags as { ask?: string[] } | null)?.ask ?? []) as string[]
  const choice = (ctx.choice ?? {}) as { value?: string; basis?: 'piece' | 'set'; perSet?: number }
  const readings = priceReadings(p.printed).map((r) => r.value)
  if (ask.includes('decimal') && (!choice.value || !readings.includes(choice.value)))
    throw new SafeError('Choose how the price reads first.')
  if (ask.includes('per_set') && !choice.basis) throw new SafeError('Choose: per set or per piece.')
  const out: MaterialisedRecord[] = []
  const part = await partFor(tx, p.partNumber, p.description)
  out.push(
    part.created
      ? { recordType: 'part', recordId: part.id }
      : { recordType: 'part', recordId: part.id, existing: true }
  )
  await tx.partAlias.createMany({
    data: [
      {
        partId: part.id,
        text: p.partNumber.slice(0, 120),
        norm: partNoNorm(p.partNumber),
        source: 'history_import',
      },
    ],
    skipDuplicates: true,
  })
  if (p.kind !== 'supplier') return out

  const raw = await tx.importCandidate.findFirst({
    where: { jobId: ctx.jobId, entity: 'supplier_quote_line', sourceKey: p.from },
    select: { payload: true },
  })
  const src = (raw?.payload ?? {}) as {
    supplierKey?: string | null
    enquiryKey?: string | null
    incoterm?: string | null
    qty?: string | null
  }
  const supplierId = await companyFor(tx, ctx.jobId, src.supplierKey ?? null)
  const enquiry = src.enquiryKey
    ? await tx.importCandidate.findFirst({
        where: {
          jobId: ctx.jobId,
          entity: 'enquiry',
          sourceKey: src.enquiryKey,
          targetType: 'enquiry',
        },
        select: { targetId: true },
      })
    : null
  if (!supplierId || !enquiry?.targetId) return out
  const unit = choice.value ?? p.value ?? readings[0] ?? null
  if (!unit || !/^-?\d+(\.\d+)?$/.test(unit)) return out
  const at = p.date ? new Date(p.date) : new Date()
  const quote = await tx.supplierQuote.create({
    data: {
      enquiryId: enquiry.targetId,
      supplierId,
      status: 'confirmed',
      currency: p.currency?.toUpperCase().slice(0, 3) ?? null,
      incoterm: src.incoterm ?? null,
      receivedAt: at,
      recordOrigin:
        c.sourceSystem === 'legacy_admin'
          ? 'legacy_admin'
          : c.sourceSystem === 'zoho_books'
            ? 'zoho'
            : 'history_import',
      ...(p.fxRate ? { fxRateToAed: new Prisma.Decimal(p.fxRate), fxLockedAt: at } : {}),
    },
    select: { id: true },
  })
  const line = await tx.supplierQuoteLine.create({
    data: {
      quoteId: quote.id,
      partId: part.id,
      offeredPartNo: p.partNumber.slice(0, 120),
      offeredDescription: (p.description ?? '').slice(0, 1000),
      unitPrice: new Prisma.Decimal(unit),
      printedUnitPrice: p.printed.slice(0, 60),
      ...(choice.basis === 'set' && choice.perSet
        ? { priceBasis: 'set', basisQty: new Prisma.Decimal(choice.perSet) }
        : choice.basis
          ? { priceBasis: choice.basis }
          : {}),
    },
    select: { id: true },
  })
  out.push(
    { recordType: 'supplier_quote', recordId: quote.id, sourceKey: `${c.sourceKey}#quote` },
    { recordType: 'supplier_quote_line', recordId: line.id, sourceKey: `${c.sourceKey}#line` }
  )
  return out
})

/** Board 120 "Same part?" → Merge as equivalent: both parts exist, one equivalence row with the import as source. */
export async function mergeAsEquivalent(
  tx: Tx,
  a: string,
  b: string
): Promise<{ partA: string; partB: string }> {
  const pa = await partFor(tx, a)
  const pb = await partFor(tx, b)
  if (pa.id === pb.id) return { partA: pa.id, partB: pb.id }
  const [x, y] = [pa.id, pb.id].sort() as [string, string]
  await tx.partEquivalence.createMany({
    data: [{ partAId: x, partBId: y, relation: 'equivalent', source: 'import' }],
    skipDuplicates: true,
  })
  return { partA: x, partB: y }
}
