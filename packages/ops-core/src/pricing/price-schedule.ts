/**
 * The client's own price schedule (S17-T08, board 161 "Fill client's form · Annex C · 12 rows mapped"). Some RFQs
 * ask for their own spreadsheet back with our prices in it. The S08 mapping already found the line table; this finds
 * the price columns in its header (unit price / rate, amount, delivery, remarks), matches each data row to a
 * quotation line (by the sheet's own line number when it has one, else in order) and plans the writes. Only those
 * cells change; values come from the client-safe quotation lines. Pure.
 */
export interface ScheduleColumns {
  rate?: string
  amount?: string
  lead?: string
  remarks?: string
}

const COLS: Array<[keyof ScheduleColumns, RegExp]> = [
  ['rate', /^(unit\s*(price|rate|cost)|rate|price(\s*per\s*unit)?|u\/?\s*price)\b/i],
  [
    'amount',
    /^(amount|total(\s*(price|amount|value))?|ext(ended)?\.?\s*(price|amount)|line\s*total)\b/i,
  ],
  ['lead', /^(delivery(\s*(time|period|weeks))?|lead\s*time|wks?|weeks)\b/i],
  ['remarks', /^(remarks?|comments?|notes?|bidder'?s?\s*remarks?)\b/i],
]

export function scheduleColumns(header: readonly { c: string; v: string }[]): ScheduleColumns {
  const out: ScheduleColumns = {}
  for (const h of header) {
    const v = h.v.trim()
    for (const [k, re] of COLS) if (!out[k] && re.test(v)) out[k] = h.c
  }
  return out
}

export interface ScheduleLine {
  lineNo: number
  status: 'priced' | 'price_to_follow' | 'not_quoted'
  rate: number | null
  amount: number | null
  leadText: string | null
  note: string | null
}

export interface ScheduleRow {
  r: number
  /** The sheet's own line number cell, when the S08 mapping has a line-number column. */
  lineNo: string | null
}

export interface ScheduleWrite {
  r: number
  c: string
  value: number | string
}

/** Rows to lines: the sheet's own numbers when every row has one that matches, otherwise in order. */
export function matchScheduleRows(
  rows: readonly ScheduleRow[],
  lines: readonly ScheduleLine[]
): Map<number, ScheduleLine> {
  const byNo = new Map(lines.map((l) => [l.lineNo, l]))
  const numbered = rows.every((r) => r.lineNo !== null && byNo.has(Number(r.lineNo)))
  const out = new Map<number, ScheduleLine>()
  rows.forEach((r, i) => {
    const l = numbered ? byNo.get(Number(r.lineNo)) : lines[i]
    if (l) out.set(r.r, l)
  })
  return out
}

export function scheduleWrites(
  matches: ReadonlyMap<number, ScheduleLine>,
  cols: ScheduleColumns
): ScheduleWrite[] {
  const out: ScheduleWrite[] = []
  for (const [r, l] of matches) {
    if (l.status === 'priced') {
      if (cols.rate && l.rate !== null) out.push({ r, c: cols.rate, value: l.rate })
      if (cols.amount && l.amount !== null) out.push({ r, c: cols.amount, value: l.amount })
      if (cols.lead && l.leadText) out.push({ r, c: cols.lead, value: l.leadText })
    } else {
      const text =
        l.status === 'price_to_follow'
          ? 'Price to follow'
          : `Not quoted${l.note ? ` · ${l.note}` : ''}`
      const target = cols.remarks ?? cols.rate
      if (target) out.push({ r, c: target, value: text })
    }
  }
  return out
}
