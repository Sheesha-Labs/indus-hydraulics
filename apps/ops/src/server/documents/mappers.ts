import 'server-only'
import {
  createSupplierSafeRfq,
  internalLineRef,
  type ClientSafeOrderDoc,
  type ClientSafeQuotation,
  type OrderDocInput,
  type SupplierSafePo,
  type SupplierSafeRfq,
} from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'

/**
 * The only place ClientSafe* / SupplierSafe* builder inputs are made from database rows (S11-T04, ADR-13). Each
 * reads exactly the fields its audience may see and passes them through the ops-core factory, which refuses a
 * forbidden key at any depth.
 *
 * The records arrive in later sprints, so these are signatures until then; calling one throws (a test proves
 * each still does, so a sprint that builds it also replaces its test):
 *   toClientSafeQuotation   S17 (quotation approval)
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

export async function toClientSafeQuotation(_quotationId: string): Promise<ClientSafeQuotation> {
  throw new MapperNotBuilt('toClientSafeQuotation', 'S17')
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

export async function toSupplierSafePo(_poId: string): Promise<SupplierSafePo> {
  throw new MapperNotBuilt('toSupplierSafePo', 'S24')
}

export async function toClientSafeOrderDoc(
  _kind: OrderDocInput['kind'],
  _orderId: string
): Promise<ClientSafeOrderDoc> {
  throw new MapperNotBuilt('toClientSafeOrderDoc', 'S24–S27')
}
