/**
 * Shipment suffixes (S25-T05; C6): one packing-list and one delivery-note number per order, allocated once; a split
 * order's documents add -01, -02 … per shipment, which consume no sequence numbers. Never supplier initials.
 */
export function shipmentDocNumber(i: { base: string; seq: number; shipmentCount: number }): string {
  if (!Number.isInteger(i.seq) || i.seq < 1) throw new RangeError('seq starts at 1')
  return i.shipmentCount <= 1 ? i.base : `${i.base}-${String(i.seq).padStart(2, '0')}`
}
