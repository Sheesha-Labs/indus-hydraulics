/**
 * IH-RFQ references (S12-T02, ADR-15): IH-RFQ-YYMM-Pnn, running per month, one per trade group, the same ref to
 * every supplier asked. Allocated only by ops.allocate_number('supplier_rfq', 'YYMM'); these helpers format and
 * read them. Matches the DB CHECK '^IH-RFQ-\d{4}-P\d{2,}$'.
 */
export const RFQ_REF_REGEX = /^IH-RFQ-(\d{2})(\d{2})-P(\d{2,})$/

export function formatRfqRef(yymm: string, n: number): string {
  if (!/^\d{4}$/.test(yymm)) throw new Error(`Bad month scope: ${yymm}`)
  if (!Number.isInteger(n) || n < 1) throw new Error(`Bad RFQ number: ${n}`)
  return `IH-RFQ-${yymm}-P${String(n).padStart(2, '0')}`
}

export function parseRfqRef(ref: string): { yymm: string; n: number } | null {
  const m = RFQ_REF_REGEX.exec(ref.trim())
  if (!m) return null
  const month = Number(m[2])
  if (month < 1 || month > 12) return null
  return { yymm: `${m[1]}${m[2]}`, n: Number(m[3]) }
}

/** The short form the board's ref card uses: "P04". */
export function shortRfqRef(ref: string): string {
  const p = parseRfqRef(ref)
  return p ? `P${String(p.n).padStart(2, '0')}` : ref
}
