import 'server-only'
import { Prisma } from '@indus/ops-db'
import { parseIndusQ } from '@indus/ops-core'
import { SafeError } from '../../../lib/safe-message'
import { registerMaterialiser } from '../candidates'
import type { MaterialisedRecord, Tx } from '../types'
import { companyFor, importedEnquiryRef, originOf } from './shared'

/**
 * Accepting a past quotation (board 119, S20-T05). The number is copied verbatim (base number and revision parsed);
 * no number is allocated: a first issue is recorded as issued_number (status issued) so the sequence knows it, and
 * every number stays an observation. Status sent / won / lost; origin set, so it never enters follow-up or validity
 * watches. Its enquiry: the accepted enquiry of the same source key, or of the merge key; "Keep as a quotation without
 * an enquiry" makes a closed placeholder enquiry (a quotation always belongs to one).
 */
type Payload = {
  number: string
  revision?: number
  date?: string | null
  currency?: string | null
  total?: string | null
  status: 'sent' | 'won' | 'lost'
  enquiryKey?: string | null
  customerZohoId?: string | null
  zohoEstimateId?: string | null
  lines?: Array<{
    position: number
    description: string
    qty: string
    unitPrice: string
    partNumber?: string
    uom?: string
  }>
}

async function enquiryFor(
  tx: Tx,
  jobId: string,
  key: string | null | undefined
): Promise<string | null> {
  if (!key) return null
  const c = await tx.importCandidate.findFirst({
    where: {
      jobId,
      entity: 'enquiry',
      sourceKey: key,
      status: { in: ['accepted', 'fixed', 'merged'] },
      targetType: 'enquiry',
    },
    select: { targetId: true },
  })
  return c?.targetId ?? null
}

registerMaterialiser('quotation', async (tx, c, ctx) => {
  const p = c.payload as unknown as Payload
  const n = parseIndusQ(p.number)
  if (!n) throw new SafeError(`${p.number} is not an INDUS/Q number.`)
  const there = await tx.quotation.findUnique({
    where: { number: n.canonical },
    select: { id: true },
  })
  if (there) {
    // A run again over the same source: the quotation it already became, not an error.
    const mine = await tx.importedRecord.findFirst({
      where: {
        sourceKey: c.sourceKey,
        recordType: 'quotation',
        recordId: there.id,
        undoneAt: null,
      },
      select: { id: true },
    })
    if (mine) return [{ recordType: 'quotation', recordId: there.id, existing: true }]
    throw new SafeError(`${n.canonical} is already in Operations.`)
  }
  const choice = (ctx.choice ?? {}) as { orphan?: boolean; threadId?: string; enquiryId?: string }
  const at = p.date ? new Date(p.date) : new Date()
  const clientId = p.customerZohoId
    ? ((
        await tx.company.findFirst({
          where: { zohoContactId: p.customerZohoId },
          select: { id: true },
        })
      )?.id ?? null)
    : null
  // The enquiry it was accepted with (board 119 accepts a matched quotation together with its enquiry).
  let enquiryId =
    (typeof choice.enquiryId === 'string' ? choice.enquiryId : null) ??
    (await enquiryFor(tx, ctx.jobId, p.enquiryKey))
  const out: MaterialisedRecord[] = []
  if (!enquiryId) {
    if (!choice.orphan && p.enquiryKey)
      throw new SafeError('Accept its enquiry first, or keep it as a quotation without an enquiry.')
    const placeholder = await tx.enquiry.create({
      data: {
        ref: await importedEnquiryRef(tx, at.getUTCFullYear()),
        title: `Quotation ${n.canonical} (imported, no enquiry)`,
        clientId: clientId ?? (await companyFor(tx, ctx.jobId, p.enquiryKey)),
        receivedVia: c.sourceSystem === 'legacy_admin' ? 'legacy_admin' : 'history_import',
        receivedAt: at,
        origin: originOf(c.sourceSystem),
        stage: p.status === 'won' ? 'won' : p.status === 'lost' ? 'lost' : 'quoted',
      },
      select: { id: true },
    })
    enquiryId = placeholder.id
    out.push({
      recordType: 'enquiry',
      recordId: placeholder.id,
      sourceKey: `${c.sourceKey}#enquiry`,
    })
  }
  const enquiry = await tx.enquiry.findUniqueOrThrow({
    where: { id: enquiryId },
    select: { clientId: true },
  })
  const q = await tx.quotation.create({
    data: {
      enquiryId,
      clientId: enquiry.clientId ?? clientId,
      number: n.canonical,
      baseNumber: n.value,
      revision: n.revision ?? p.revision ?? 1,
      currency: (p.currency ?? 'AED').toUpperCase().slice(0, 3),
      vatTreatment: 'local_standard',
      status: p.status,
      quotationDate: at,
      sentAt: at,
      total: new Prisma.Decimal(p.total && /^-?\d+(\.\d+)?$/.test(p.total) ? p.total : '0'),
      origin: originOf(c.sourceSystem),
      ...(p.zohoEstimateId ? { zohoEstimateId: p.zohoEstimateId } : {}),
    },
    select: { id: true },
  })
  out.unshift({ recordType: 'quotation', recordId: q.id })
  for (const [i, l] of (p.lines ?? []).entries()) {
    const ok = (v: string) => /^-?\d+(\.\d+)?$/.test(v)
    await tx.quotationLine.create({
      data: {
        quotationId: q.id,
        position: i + 1,
        lineNo: l.position || i + 1,
        description: l.description.slice(0, 1000),
        qty: new Prisma.Decimal(ok(l.qty) ? l.qty : '1'),
        uom: l.uom?.slice(0, 12) || 'pcs',
        ...(ok(l.unitPrice)
          ? { rate: new Prisma.Decimal(l.unitPrice), status: 'priced' as const }
          : { status: 'not_quoted' as const }),
        ...(l.partNumber ? { clientPartNo: l.partNumber.slice(0, 120) } : {}),
      },
    })
  }
  if (!n.revision)
    await tx.issuedNumber.createMany({
      data: [
        {
          sequenceKey: 'quotation',
          value: BigInt(n.value),
          formatted: n.canonical,
          status: 'issued',
          recordType: 'quotation',
          recordId: q.id,
        },
      ],
      skipDuplicates: true,
    })
  return out
})
