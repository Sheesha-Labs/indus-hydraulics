import 'server-only'
import { listAwaitingAll, listCarriedAll } from '../server/settings/signoff-any'

/**
 * S37-T06 · the sign-off list for the review meeting (Owner): every awaiting or carried row as CSV, with the area,
 * the label, a short value summary, the note and the review date. Values only as the list shows them (no secrets:
 * the awaiting view never carries one).
 */
const cell = (v: unknown): string => {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export async function exportSignoffList(): Promise<string> {
  const [awaiting, carried] = await Promise.all([listAwaitingAll(), listCarriedAll()])
  const head = ['status', 'area', 'table', 'key', 'label', 'value', 'note', 'review_on', 'carried_by']
  const rows = [
    ...awaiting.map((a) => ['awaiting', a.area, a.sourceTable, a.rowKey, a.label, (a.value ?? '').slice(0, 120), '', '', '']),
    ...carried.map((c) => ['carried', c.area, c.sourceTable, c.rowKey, c.label, '', c.note ?? '', c.reviewOn ?? '', c.byInitials ?? '']),
  ]
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\n') + '\n'
}
