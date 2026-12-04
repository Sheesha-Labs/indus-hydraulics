/**
 * Report CSV (S33-T05): RFC 4180 quoting, a UTF-8 byte-order mark so spreadsheets read the encoding, ISO dates,
 * plain numbers with a dot decimal, and formula-injection protection (a cell starting with =, +, -, @, a tab or a
 * carriage return gets a leading apostrophe). Columns that carry internal economics are flagged sensitive and are
 * left out entirely for a viewer who may not see margins. Pure.
 */
export type CsvValue = string | number | boolean | Date | null | undefined

export interface CsvColumn<R> {
  key: string
  header: string
  value: (row: R) => CsvValue
  sensitive?: boolean
}

export const CSV_BOM = '﻿'
const RISKY = /^[=+\-@\t\r]/

export function csvCell(v: CsvValue): string {
  if (v === null || v === undefined) return ''
  let s: string
  if (v instanceof Date) s = v.toISOString()
  else if (typeof v === 'number') s = Number.isFinite(v) ? String(v) : ''
  else if (typeof v === 'boolean') s = v ? 'yes' : 'no'
  else s = v
  // A negative number is data, not a formula; any other risky lead is neutralised.
  if (typeof v !== 'number' && RISKY.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** The columns a viewer gets: sensitive ones are absent (not blank) without margins. */
export function visibleColumns<R>(
  columns: readonly CsvColumn<R>[],
  marginsVisible: boolean
): CsvColumn<R>[] {
  return columns.filter((c) => marginsVisible || !c.sensitive)
}

export function toCsv<R>(
  columns: readonly CsvColumn<R>[],
  rows: readonly R[],
  note?: string
): string {
  const lines = [columns.map((c) => csvCell(c.header)).join(',')]
  for (const r of rows) lines.push(columns.map((c) => csvCell(c.value(r))).join(','))
  if (note) lines.push(csvCell(note))
  return `${CSV_BOM}${lines.join('\r\n')}\r\n`
}

export const EXPORT_ROW_CAP = 20_000
export const EXPORT_MAX_BYTES = 5 * 1024 * 1024

/** indus-overdue-everyone-2026-12-04.csv */
export function exportFilename(report: string, scope: string, day: string): string {
  return `indus-${report}-${scope.replace(/[^a-z0-9-]/gi, '')}-${day}.csv`
}
