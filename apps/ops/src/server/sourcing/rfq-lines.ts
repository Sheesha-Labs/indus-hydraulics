import 'server-only'
import { internalLineRef, type RfqEmailLine } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { sentDescriptionOf } from './draft-rfq'

/**
 * The lines of an RFQ as the supplier saw them (S14 follow-ups): our internal ref, the maker's part number, the
 * description as sent (client identifiers already stripped by S12) and the quantity asked. Dropped lines are left
 * out unless asked for. The client's part number and item code are read only to scrub them from a description
 * that was never sent; the identifier check still runs on every draft.
 */
export async function rfqEmailLines(
  rfqId: string,
  opts: { includeDropped?: boolean; lineIds?: readonly string[] } = {}
): Promise<Array<RfqEmailLine & { lineId: string; lineNo: number }>> {
  const rfq = await opsDb.supplierRfq.findUniqueOrThrow({
    where: { id: rfqId },
    select: {
      enquiry: { select: { ref: true } },
      lines: {
        where: {
          ...(opts.includeDropped ? {} : { droppedAt: null }),
          ...(opts.lineIds ? { lineId: { in: [...opts.lineIds] } } : {}),
        },
        orderBy: { position: 'asc' },
        select: {
          lineId: true,
          position: true,
          qtyAsked: true,
          sentDescription: true,
          line: {
            select: {
              no: true,
              description: true,
              clientPartNo: true,
              clientItemCode: true,
              uom: true,
              requestedMake: true,
              part: { select: { partNo: true } },
            },
          },
        },
      },
    },
  })
  return rfq.lines.map((l) => ({
    lineId: l.lineId,
    lineNo: l.line.no,
    position: l.position,
    internalRef: internalLineRef(rfq.enquiry.ref, l.line.no),
    partNo: l.line.part?.partNo ?? null,
    // As sent; a line added after sending is cleaned the same way the RFQ cleaned it (S12).
    description:
      l.sentDescription ??
      sentDescriptionOf(
        l.line.description,
        [l.line.clientPartNo, l.line.clientItemCode],
        internalLineRef(rfq.enquiry.ref, l.line.no)
      ),
    qty: Number(l.qtyAsked.toString()).toString(),
    uom: l.line.uom,
    make: l.line.requestedMake?.trim() || 'Any approved',
  }))
}
