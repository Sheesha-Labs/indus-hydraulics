import 'server-only'
import {
  createClientSafeOrderDoc,
  createClientSafeQuotation,
  createSupplierSafePo,
  createSupplierSafeRfq,
  docDate,
  internalLineRef,
  type ClientSafeOrderDoc,
  type ClientSafeQuotation,
  type OrderDocInput,
  type ShippingDocInput,
  type SupplierSafePo,
  type SupplierSafeRfq,
} from '@indus/ops-core'
import { opsDb, Prisma } from '@indus/ops-db'

/**
 * The only place ClientSafe* / SupplierSafe* builder inputs are made from database rows (S11-T04, ADR-13). Each
 * reads exactly the fields its audience may see and passes them through the ops-core factory, which refuses a
 * forbidden key at any depth.
 *
 * The records arrive in later sprints, so these are signatures until then; calling one throws (a test proves
 * each still does, so a sprint that builds it also replaces its test):
 *   toClientSafeQuotation   built in S17-T03: client-safe columns only (select, never omit)
 *   toSupplierSafeRfq       built in S12-T04: our line refs, the cleaned descriptions as sent, quantities, the
 *                           delivery point Dubai, UAE; the supplier block is generic (one PDF per ref goes to every
 *                           supplier asked)
 *   toSupplierSafePo        S24 (supplier POs)
 *   toClientSafeOrderDoc    S24–S27 (OA, PI, PL, DN, tax invoice, credit note)
 */
export class MapperNotBuilt extends Error {
  constructor(
    readonly mapper: string,
    readonly sprint: string
  ) {
    super(`${mapper} arrives in ${sprint}`)
  }
}

/**
 * The client quotation's input (S17-T03): a Prisma `select` of client-safe columns only (never `omit`), so a
 * cost, margin, supplier or internal note is never read. Lines print the client's part number under the
 * description, delivery in weeks, VAT per line by the quotation's treatment, and the reason a line has no price.
 */
export async function toClientSafeQuotation(
  quotationId: string,
  opts: { date?: string; previewNumber?: string; notes?: { label: string; text: string }[] } = {}
): Promise<ClientSafeQuotation> {
  const q = await opsDb.quotation.findUniqueOrThrow({
    where: { id: quotationId },
    select: {
      number: true,
      revision: true,
      kind: true,
      quotationDate: true,
      clientRef: true,
      currency: true,
      incoterm: true,
      incotermPlace: true,
      validityDays: true,
      validUntil: true,
      vatTreatment: true,
      fxRateToAed: true,
      client: { select: { name: true, legalName: true, city: true, country: true } },
      attention: { select: { name: true } },
      lines: {
        orderBy: { position: 'asc' },
        select: {
          lineNo: true,
          description: true,
          clientPartNo: true,
          qty: true,
          uom: true,
          rate: true,
          leadWeeks: true,
          leadText: true,
          taxPct: true,
          status: true,
          notQuotedReason: true,
          expectedBy: true,
        },
      },
    },
  })
  const date =
    opts.date ??
    q.quotationDate?.toISOString().slice(0, 10) ??
    new Date().toISOString().slice(0, 10)
  const until =
    q.validUntil?.toISOString().slice(0, 10) ??
    new Date(Date.parse(`${date}T00:00:00Z`) + q.validityDays * 86_400_000)
      .toISOString()
      .slice(0, 10)
  const vatApplies = q.lines.some((l) => l.taxPct && !l.taxPct.isZero())
  const place = [q.incoterm, q.incotermPlace].filter(Boolean).join(' ')
  return createClientSafeQuotation({
    number: q.number,
    ...(opts.previewNumber ? { previewNumber: opts.previewNumber } : {}),
    ...(q.revision > 1 ? { revision: q.revision } : {}),
    ...(q.kind === 'supplementary' ? { supplementary: true } : {}),
    date,
    currency: q.currency,
    billTo: {
      label: 'Bill to',
      name: q.client?.legalName || q.client?.name || 'Client',
      lines: [
        ...(q.attention?.name ? [`Attn: ${q.attention.name}`] : []),
        [q.client?.city, q.client?.country].filter(Boolean).join(', '),
      ].filter(Boolean),
    },
    lines: q.lines.map((l) => ({
      lineNo: l.lineNo,
      description: l.description,
      ...(l.clientPartNo ? { clientPartNumber: l.clientPartNo } : {}),
      qty: l.qty.toDecimalPlaces(4).toString(),
      uom: l.uom,
      ...(l.status === 'priced' && l.rate ? { rate: l.rate.toDecimalPlaces(4).toString() } : {}),
      ...(l.leadWeeks
        ? { delivery: l.leadWeeks.toDecimalPlaces(0).toString() }
        : l.leadText
          ? { delivery: l.leadText }
          : {}),
      vat: l.taxPct && !l.taxPct.isZero() ? ('standard' as const) : ('zero_rated' as const),
      state: l.status,
      ...(l.status === 'not_quoted'
        ? { note: l.notQuotedReason ?? 'no source available' }
        : l.status === 'price_to_follow'
          ? {
              note: `Price to follow${l.expectedBy ? ` · expected by ${docDate(l.expectedBy.toISOString().slice(0, 10))}` : ''}`,
            }
          : {}),
    })),
    ...(vatApplies && q.currency !== 'AED' && q.fxRateToAed
      ? { aedRate: q.fxRateToAed.toDecimalPlaces(4).toString() }
      : {}),
    validity: docDate(until),
    ...(q.clientRef ? { clientRef: q.clientRef } : {}),
    ...(place ? { incoterm: place } : {}),
    ...(opts.notes?.length ? { notes: opts.notes } : {}),
  })
}

export async function toSupplierSafeRfq(
  rfqId: string,
  opts: { date: string; replyBy: string; currency?: string; fromName: string; fromAddress: string }
): Promise<SupplierSafeRfq> {
  const r = await opsDb.supplierRfq.findUniqueOrThrow({
    where: { id: rfqId },
    select: {
      ref: true,
      enquiry: { select: { ref: true } },
      tradeGroup: { select: { name: true } },
      lines: {
        where: { droppedAt: null },
        orderBy: { position: 'asc' },
        select: {
          position: true,
          qtyAsked: true,
          sentDescription: true,
          line: {
            select: { no: true, uom: true, description: true, part: { select: { partNo: true } } },
          },
        },
      },
    },
  })
  return createSupplierSafeRfq({
    ref: r.ref,
    date: opts.date,
    replyBy: opts.replyBy,
    ...(opts.currency ? { currency: opts.currency } : {}),
    supplier: { label: 'To', name: 'Suppliers invited to quote', lines: [] },
    from: { label: 'From', name: opts.fromName, lines: [opts.fromAddress] },
    deliveryPoint: 'Dubai, UAE',
    subject: `${(r.tradeGroup?.name ?? 'Request').toUpperCase()} · ${r.lines.length} LINE${r.lines.length === 1 ? '' : 'S'} · DELIVERY DUBAI, UAE`,
    lines: r.lines.map((l) => ({
      lineNo: l.position,
      ourRef: internalLineRef(r.enquiry.ref, l.line.no),
      ...(l.line.part?.partNo ? { partNumber: l.line.part.partNo } : {}),
      description: l.sentDescription ?? l.line.description,
      qty: l.qtyAsked.toString() as never,
      uom: l.line.uom,
    })),
  })
}

/**
 * S24-T04: a supplier PO. Lines carry our internal reference, the supplier's own part number and the description
 * as the supplier saw it on the RFQ (cleaned of the client's identity before it was ever sent); the delivery point
 * is Indus's, never the client's site. No client name, PO, part number, site or project can reach it.
 */
export async function toSupplierSafePo(
  poId: string,
  opts: {
    number?: string | null
    previewNumber?: string
    date: string
    fromName: string
    fromAddress: string
  }
): Promise<SupplierSafePo> {
  const po = await opsDb.supplierPo.findUniqueOrThrow({
    where: { id: poId },
    select: {
      number: true,
      currency: true,
      incoterm: true,
      incotermPlace: true,
      readyDateRequested: true,
      supplier: { select: { name: true, legalName: true, city: true, country: true } },
      supplierQuote: { select: { supplierRef: true } },
      order: { select: { enquiry: { select: { ref: true } } } },
      lines: {
        orderBy: { position: 'asc' },
        select: {
          position: true,
          description: true,
          partNo: true,
          qty: true,
          unitPrice: true,
          readyDate: true,
          orderLine: { select: { lineNo: true, uom: true } },
        },
      },
    },
  })
  return createSupplierSafePo({
    number: opts.number ?? po.number,
    ...(opts.previewNumber ? { previewNumber: opts.previewNumber } : {}),
    date: opts.date,
    currency: po.currency,
    supplier: {
      label: 'To',
      name: po.supplier.legalName || po.supplier.name,
      lines: [[po.supplier.city, po.supplier.country].filter(Boolean).join(', ')].filter(Boolean),
    },
    from: { label: 'From', name: opts.fromName, lines: [opts.fromAddress] },
    deliveryPoint: [po.incoterm, po.incotermPlace].filter(Boolean).join(' ') || 'Dubai, UAE',
    ...(po.supplierQuote?.supplierRef ? { offerRef: po.supplierQuote.supplierRef } : {}),
    ...(po.readyDateRequested
      ? { deliverBy: po.readyDateRequested.toISOString().slice(0, 10) }
      : {}),
    lines: po.lines.map((l) => ({
      lineNo: l.position,
      ourRef: internalLineRef(po.order.enquiry.ref, l.orderLine.lineNo),
      ...(l.partNo ? { partNumber: l.partNo } : {}),
      description: l.description,
      qty: l.qty.toDecimalPlaces(4).toString() as never,
      uom: l.orderLine.uom,
      rate: l.unitPrice.toDecimalPlaces(4).toString() as never,
      ...(l.readyDate ? { targetDate: l.readyDate.toISOString().slice(0, 10) } : {}),
    })),
  })
}

/**
 * S24-T02: the order acknowledgement and the advance proforma, from the order's lines (the client's prices) and
 * the quotation's VAT treatment; never a supplier, cost or margin field. Invoices, credit notes and shipping
 * documents follow in S26–S27.
 */
export async function toClientSafeOrderDoc(
  kind: OrderDocInput['kind'],
  orderId: string,
  opts: { number?: string | null; previewNumber?: string; date?: string } = {}
): Promise<ClientSafeOrderDoc> {
  if (kind !== 'oa' && kind !== 'pi')
    throw new MapperNotBuilt(`toClientSafeOrderDoc(${kind})`, 'S26–S27')
  const o = await opsDb.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      clientPoNumber: true,
      clientPoDate: true,
      currency: true,
      incoterm: true,
      deliveryPoint: true,
      requiredDeliveryDate: true,
      advancePct: true,
      client: { select: { name: true, legalName: true, city: true, country: true } },
      contact: { select: { name: true } },
      quotation: { select: { number: true, fxRateToAed: true } },
      lines: {
        where: { cancelledQty: { equals: 0 } },
        orderBy: { lineNo: 'asc' },
        select: {
          lineNo: true,
          description: true,
          clientPartNo: true,
          qty: true,
          uom: true,
          rate: true,
          readyDate: true,
          quotationLine: { select: { taxPct: true } },
        },
      },
    },
  })
  const date = opts.date ?? new Date().toISOString().slice(0, 10)
  const vatApplies = o.lines.some(
    (l) => l.quotationLine?.taxPct && !l.quotationLine.taxPct.isZero()
  )
  const base = {
    number: opts.number ?? null,
    ...(opts.previewNumber ? { previewNumber: opts.previewNumber } : {}),
    date,
    currency: o.currency,
    billTo: {
      label: 'Bill to',
      name: o.client.legalName || o.client.name,
      lines: [
        ...(o.contact?.name ? [`Attn: ${o.contact.name}`] : []),
        [o.client.city, o.client.country].filter(Boolean).join(', '),
      ].filter(Boolean),
    },
    clientPo: `${o.clientPoNumber}${o.clientPoDate ? ` of ${docDate(o.clientPoDate.toISOString().slice(0, 10))}` : ''}`,
    lines: o.lines.map((l) => ({
      lineNo: l.lineNo,
      description: l.description,
      ...(l.clientPartNo ? { clientPartNumber: l.clientPartNo } : {}),
      qty: l.qty.toDecimalPlaces(4).toString(),
      uom: l.uom,
      rate: l.rate.toDecimalPlaces(4).toString(),
      ...(l.readyDate ? { delivery: docDate(l.readyDate.toISOString().slice(0, 10)) } : {}),
      vat:
        l.quotationLine?.taxPct && !l.quotationLine.taxPct.isZero()
          ? ('standard' as const)
          : ('zero_rated' as const),
      state: 'priced' as const,
    })),
    ...(vatApplies && o.currency !== 'AED' && o.quotation?.fxRateToAed
      ? { aedRate: o.quotation.fxRateToAed.toDecimalPlaces(4).toString() }
      : {}),
  }
  const place = [o.incoterm, o.deliveryPoint].filter(Boolean).join(' ')
  if (kind === 'oa')
    return createClientSafeOrderDoc({
      ...base,
      kind: 'oa',
      ...(o.quotation?.number ? { quotationRef: o.quotation.number } : {}),
      ...(place || o.requiredDeliveryDate
        ? {
            delivery: [
              place,
              o.requiredDeliveryDate
                ? `by ${docDate(o.requiredDeliveryDate.toISOString().slice(0, 10))}`
                : null,
            ]
              .filter(Boolean)
              .join(' · '),
          }
        : {}),
    })
  return createClientSafeOrderDoc({
    ...base,
    kind: 'pi',
    advancePct: (o.advancePct ?? new Prisma.Decimal(0)).toDecimalPlaces(2).toString(),
  })
}

/**
 * S26-T01/T02: the packing list and delivery note of one shipment, client-safe (no price, no supplier field): the
 * client's PO, the shipment's lines and quantities, the cases and gross weight when known, and the shipment's place
 * in the order (`-01`, `-02` only when the order ships in more than one).
 */
export async function toClientSafeShippingDoc(
  kind: 'pl' | 'dn',
  orderId: string,
  shipmentId: string,
  opts: { number?: string | null; previewNumber?: string; date?: string } = {}
): Promise<ClientSafeOrderDoc> {
  const [o, ships] = await Promise.all([
    opsDb.order.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        clientPoNumber: true,
        clientPoDate: true,
        currency: true,
        deliveryPoint: true,
        client: { select: { name: true, legalName: true, city: true, country: true } },
        contact: { select: { name: true } },
      },
    }),
    opsDb.shipment.findMany({
      where: { orderId, status: { not: 'cancelled' } },
      orderBy: { seq: 'asc' },
      select: {
        id: true,
        cases: true,
        grossKg: true,
        lines: {
          select: {
            qty: true,
            orderLine: {
              select: { lineNo: true, description: true, clientPartNo: true, uom: true },
            },
          },
        },
      },
    }),
  ])
  const s = ships.find((x) => x.id === shipmentId)
  if (!s) throw new MapperNotBuilt('toClientSafeShippingDoc(unknown shipment)', 'S26')
  const lines = [...s.lines].sort((a, b) => a.orderLine.lineNo - b.orderLine.lineNo)
  const doc: ShippingDocInput = {
    kind,
    number: opts.number ?? null,
    ...(opts.previewNumber ? { previewNumber: opts.previewNumber } : {}),
    date: opts.date ?? new Date().toISOString().slice(0, 10),
    currency: o.currency,
    billTo: {
      label: 'Consignee',
      name: o.client.legalName || o.client.name,
      lines: [
        ...(o.contact?.name ? [`Attn: ${o.contact.name}`] : []),
        o.deliveryPoint ?? [o.client.city, o.client.country].filter(Boolean).join(', '),
      ].filter((x): x is string => !!x),
    },
    clientPo: `${o.clientPoNumber}${o.clientPoDate ? ` of ${docDate(o.clientPoDate.toISOString().slice(0, 10))}` : ''}`,
    shipmentNo: ships.indexOf(s) + 1,
    shipmentCount: ships.length,
    ...(s.cases ? { packages: s.cases } : {}),
    ...(s.grossKg ? { grossKg: s.grossKg.toDecimalPlaces(4).toString() } : {}),
    from: { label: 'From', name: 'Indus Hydraulic Power Trading LLC', lines: ['Dubai, UAE'] },
    lines: lines.map((l) => ({
      lineNo: l.orderLine.lineNo,
      description: l.orderLine.description,
      ...(l.orderLine.clientPartNo ? { clientPartNumber: l.orderLine.clientPartNo } : {}),
      qty: l.qty.toDecimalPlaces(4).toString(),
      uom: l.orderLine.uom,
      state: 'priced' as const,
    })),
  }
  return createClientSafeOrderDoc(doc)
}
