import 'server-only'
import { encodeEvidenceId, NO_LIST_NOTE } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { cache } from 'react'
import { loadVendorInput, type CommodityList } from '../server/tenders/approved-makes'

/** Board 175's read (S32-T04): the stored check rows with their line, list, offer and coverage. */
export interface VendorRow {
  id: string
  lineNo: number
  lineDesc: string
  commodity: string | null
  listed: string
  listSource: { label: string; href: string | null } | null
  remembered: string | null
  offer: string
  supplierShort: string
  result: 'listed' | 'not_listed' | 'excluded' | 'offered_as_alternative'
  decision: string | null
  coveredBy: { make: string; supplierShort: string } | null
}

export interface TenderVendorsView {
  enquiryRef: string
  tenderId: string
  tenderStatus: string
  rows: VendorRow[]
  lists: CommodityList[]
  buyerCompanyId: string | null
  unchecked: number
}

const short = (name: string) => name.split(/\s+/).slice(0, 2).join(' ')

async function load(ref: string): Promise<TenderVendorsView | null> {
  const t = await opsDb.tender.findFirst({
    where: { enquiry: { ref } },
    select: { id: true, status: true, buyerCompanyId: true },
  })
  if (!t) return null
  const [input, checks] = await Promise.all([
    loadVendorInput(opsDb, t.id),
    opsDb.approvedMakeCheck.findMany({
      where: { tenderId: t.id },
      select: {
        id: true,
        lineId: true,
        supplierQuoteLineId: true,
        commodity: true,
        offeredMake: true,
        result: true,
        decision: true,
        coveredByCheckId: true,
        supplierId: true,
      },
    }),
  ])
  const byId = new Map(checks.map((c) => [c.id, c]))
  const names = new Map(
    input.lines.flatMap((l) => l.offers.map((o) => [o.supplierId, o.supplierName] as const))
  )
  const lineOf = new Map(input.lines.map((l) => [l.lineId, l]))
  const rows: VendorRow[] = checks
    .map((c) => {
      const line = lineOf.get(c.lineId)
      const list = c.commodity ? input.lists.find((x) => x.commodity === c.commodity) : null
      const cover = c.coveredByCheckId ? byId.get(c.coveredByCheckId) : null
      return {
        id: c.id,
        lineNo: line?.no ?? 0,
        lineDesc: line?.description ?? '',
        commodity: c.commodity,
        listed: list ? list.makes.map((m) => m.make).join(', ') : NO_LIST_NOTE,
        listSource: list
          ? {
              label: list.rememberedFrom ? `Remembered from ${list.rememberedFrom}` : list.sourcePage ? `p.${list.sourcePage}` : 'Tender',
              href: list.sourceSpanId ? `/why/${encodeEvidenceId({ kind: 'span', spanId: list.sourceSpanId })}` : null,
            }
          : null,
        remembered: list?.rememberedFrom ?? null,
        offer: c.offeredMake,
        supplierShort: short(names.get(c.supplierId ?? '') ?? 'Supplier'),
        result: c.result,
        decision: c.decision,
        coveredBy: cover ? { make: cover.offeredMake, supplierShort: short(names.get(cover.supplierId ?? '') ?? 'Supplier') } : null,
      }
    })
    .sort((a, b) => a.lineNo - b.lineNo || a.offer.localeCompare(b.offer))
  const offers = input.lines.reduce((n, l) => n + l.offers.length, 0)
  return {
    enquiryRef: ref,
    tenderId: t.id,
    tenderStatus: t.status,
    rows,
    lists: input.lists,
    buyerCompanyId: t.buyerCompanyId,
    unchecked: Math.max(0, offers - checks.length),
  }
}

export const getTenderVendors = cache((ref: string) => load(ref))
