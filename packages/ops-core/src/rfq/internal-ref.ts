/**
 * Our internal line reference (S12-T04, board 63 "Client part numbers … Replaced by 0444-01"): the last four digits
 * of the ENQ number and the two-digit line number. Suppliers see this, never the client's item code.
 */
export function internalLineRef(enquiryRef: string, lineNo: number): string {
  const digits = enquiryRef.replace(/\D/g, '')
  const last4 = digits.slice(-4).padStart(4, '0')
  return `${last4}-${String(lineNo).padStart(2, '0')}`
}
