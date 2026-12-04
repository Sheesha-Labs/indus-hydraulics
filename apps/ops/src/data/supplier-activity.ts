import 'server-only'
import { opsDb } from '@indus/ops-db'

/**
 * Board 129's RFQs and quotes, Prices and Orders sections (S12, S16, S24 wiring): what Ops already holds for one
 * supplier, newest first, 100 rows. One query each. Supplier costs are shown to both roles (margins are not).
 */
const LIMIT = 100
const words = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

export interface SupplierRfqRow {
  id: string
  rfqRef: string
  enquiryRef: string
  status: string
  sentAt: Date | null
  repliedAt: Date | null
  chasers: number
  quote: { status: string; total: string | null; currency: string | null } | null
}

export async function supplierRfqRows(supplierId: string): Promise<SupplierRfqRow[]> {
  const rows = await opsDb.supplierRfqRecipient.findMany({
    where: { supplierId },
    orderBy: [{ sentAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
    take: LIMIT,
    select: {
      id: true,
      status: true,
      sentAt: true,
      repliedAt: true,
      chasersSent: true,
      rfq: { select: { ref: true, enquiry: { select: { ref: true } } } },
      quotes: {
        where: { supersededBy: null, status: { notIn: ['rejected', 'duplicate'] } },
        orderBy: { receivedAt: 'desc' },
        take: 1,
        select: { status: true, totalAmount: true, currency: true },
      },
    },
  })
  return rows.map((r) => {
    const q = r.quotes[0]
    return {
      id: r.id,
      rfqRef: r.rfq.ref,
      enquiryRef: r.rfq.enquiry.ref,
      status: words(r.status),
      sentAt: r.sentAt,
      repliedAt: r.repliedAt,
      chasers: r.chasersSent,
      quote: q
        ? {
            status: words(q.status),
            total: q.totalAmount?.toString() ?? null,
            currency: q.currency,
          }
        : null,
    }
  })
}

export interface SupplierPriceRow {
  id: string
  partNo: string | null
  description: string
  qty: string | null
  uom: string | null
  unitPrice: string | null
  currency: string | null
  lead: string | null
  quotedAt: Date
  enquiryRef: string
}

export async function supplierPriceRows(supplierId: string): Promise<SupplierPriceRow[]> {
  const rows = await opsDb.supplierQuoteLine.findMany({
    where: {
      unitPrice: { not: null },
      // Confirmed quotes only: a quote waiting for review may still hold a reading a person has not chosen.
      quote: { supplierId, status: 'confirmed' },
    },
    orderBy: [{ quote: { receivedAt: 'desc' } }, { id: 'desc' }],
    take: LIMIT,
    select: {
      id: true,
      offeredPartNo: true,
      offeredDescription: true,
      qtyOffered: true,
      uom: true,
      unitPrice: true,
      leadTimeText: true,
      part: { select: { partNo: true } },
      enquiryLine: { select: { description: true } },
      quote: { select: { currency: true, receivedAt: true, enquiry: { select: { ref: true } } } },
    },
  })
  return rows.map((l) => ({
    id: l.id,
    partNo: l.offeredPartNo ?? l.part?.partNo ?? null,
    description: l.offeredDescription ?? l.enquiryLine?.description ?? '',
    qty: l.qtyOffered?.toString() ?? null,
    uom: l.uom,
    unitPrice: l.unitPrice?.toString() ?? null,
    currency: l.quote.currency,
    lead: l.leadTimeText,
    quotedAt: l.quote.receivedAt,
    enquiryRef: l.quote.enquiry.ref,
  }))
}

export interface SupplierPoRow {
  id: string
  number: string | null
  revision: number
  orderRef: string
  status: string
  total: string
  currency: string
  ready: Date | null
  sentAt: Date | null
}

export async function supplierPoRows(supplierId: string): Promise<SupplierPoRow[]> {
  const rows = await opsDb.supplierPo.findMany({
    where: { supplierId },
    orderBy: [{ createdAt: 'desc' }],
    take: LIMIT,
    select: {
      id: true,
      number: true,
      revision: true,
      status: true,
      total: true,
      currency: true,
      readyDateCurrent: true,
      readyDatePromised: true,
      sentAt: true,
      order: { select: { ref: true } },
    },
  })
  return rows.map((p) => ({
    id: p.id,
    number: p.number,
    revision: p.revision,
    orderRef: p.order.ref,
    status: words(p.status),
    total: p.total.toString(),
    currency: p.currency,
    ready: p.readyDateCurrent ?? p.readyDatePromised,
    sentAt: p.sentAt,
  }))
}
