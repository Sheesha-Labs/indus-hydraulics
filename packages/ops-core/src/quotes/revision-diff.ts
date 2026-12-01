import { compare, div, mul, sub, toDecimalString, type DecimalString } from '../money/decimal'

/**
 * Board 145 · v1 → v2 of a supplier quote (S15-T06): per line the unit price with its % change, the lead time in
 * weeks, and the header terms that changed (Incoterm, validity in days, payment). Computed in code; the printed
 * values are shown as printed.
 */
export interface RevisionSide {
  lines: ReadonlyArray<{
    key: string
    label: string
    position: number | null
    unitPrice: DecimalString | null
    printed: string | null
    leadTimeDays: number | null
    leadTimeText: string | null
  }>
  incoterm: string | null
  validityDays: number | null
  payment: string | null
  currency: string | null
}

export interface DiffRow {
  no: string
  field: string
  v1: string
  v2: string
  delta: string
  /** For tone: down is cheaper / sooner. */
  direction: 'down' | 'up' | 'changed'
}

/** (v2 − v1) / v1 as a signed percentage, one place: "−6.6%". */
export function pctChange(v1: DecimalString, v2: DecimalString): string {
  if (compare(v1, '0') === 0) return 'changed'
  const p = toDecimalString(div(mul(sub(v2, v1), '100'), v1), 1)
  return `${p.startsWith('-') ? '−' : '+'}${p.replace('-', '')}%`
}

const ccy = (c: string | null, v: DecimalString) =>
  `${c ? `${c} ` : ''}${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export function revisionDiff(v1: RevisionSide, v2: RevisionSide): DiffRow[] {
  const rows: DiffRow[] = []
  for (const b of v2.lines) {
    const a = v1.lines.find((x) => x.key === b.key)
    if (!a) continue
    if (a.unitPrice && b.unitPrice && compare(a.unitPrice, b.unitPrice) !== 0)
      rows.push({
        no: String(b.position ?? '—'),
        field: `Unit price ${b.label}`,
        v1: ccy(v1.currency, a.unitPrice),
        v2: ccy(v2.currency, b.unitPrice),
        delta: pctChange(a.unitPrice, b.unitPrice),
        direction: compare(b.unitPrice, a.unitPrice) < 0 ? 'down' : 'up',
      })
  }
  for (const b of v2.lines) {
    const a = v1.lines.find((x) => x.key === b.key)
    if (
      !a ||
      a.leadTimeDays === null ||
      b.leadTimeDays === null ||
      a.leadTimeDays === b.leadTimeDays
    )
      continue
    const wk = Math.round((b.leadTimeDays - a.leadTimeDays) / 7)
    rows.push({
      no: String(b.position ?? '—'),
      field: 'Lead time',
      v1: a.leadTimeText ?? `${a.leadTimeDays} d`,
      v2: b.leadTimeText ?? `${b.leadTimeDays} d`,
      delta: wk
        ? `${wk < 0 ? '−' : '+'}${Math.abs(wk)} wk`
        : `${b.leadTimeDays - a.leadTimeDays > 0 ? '+' : '−'}${Math.abs(b.leadTimeDays - a.leadTimeDays)} d`,
      direction: b.leadTimeDays < a.leadTimeDays ? 'down' : 'up',
    })
    break
  }
  if ((v1.incoterm ?? '') !== (v2.incoterm ?? '') && (v1.incoterm || v2.incoterm))
    rows.push({
      no: '—',
      field: 'Incoterm',
      v1: v1.incoterm ?? '—',
      v2: v2.incoterm ?? '—',
      delta: 'changed',
      direction: 'changed',
    })
  if (v1.validityDays !== v2.validityDays && v1.validityDays !== null && v2.validityDays !== null) {
    const d = v2.validityDays - v1.validityDays
    rows.push({
      no: '—',
      field: 'Validity',
      v1: `${v1.validityDays} days`,
      v2: `${v2.validityDays} days`,
      delta: `${d > 0 ? '+' : '−'}${Math.abs(d)} d`,
      direction: d > 0 ? 'up' : 'down',
    })
  }
  if ((v1.payment ?? '') !== (v2.payment ?? '') && (v1.payment || v2.payment))
    rows.push({
      no: '—',
      field: 'Payment',
      v1: v1.payment ?? '—',
      v2: v2.payment ?? '—',
      delta: 'changed',
      direction: 'changed',
    })
  return rows
}
