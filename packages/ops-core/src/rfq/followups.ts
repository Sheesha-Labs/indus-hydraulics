import { fillTemplate } from '../sending/templates'
import { replySubject } from '../sending/threading'
import { linesHtml, linesText, type RfqEmailLine } from './draft'

/**
 * Follow-up emails in a supplier's RFQ thread (S14): chasers (board 138), RFQ updates (139), polite withdrawals
 * (140) and the client's answer shared back (64/108). Wording is the DB template; code fills placeholders and the
 * tables, and the subject is the RFQ's own with a single "Re: " so Gmail keeps the thread (08-map §1.9). The inputs
 * are supplier-safe by type, as for the RFQ itself: lines carry our internal ref, the maker's part number, the
 * cleaned description and the quantity, never a client identifier.
 */
export interface FollowUpTable {
  text: string
  html: string
}

export interface FollowUpEmail {
  subject: string
  bodyText: string
  bodyHtml: string
  /** Placeholders the template named that had no value; the draft is not usable until they do. */
  missing: string[]
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function linesTable(lines: readonly RfqEmailLine[]): FollowUpTable {
  return { text: linesText(lines), html: linesHtml(lines) }
}

/** A text block that must reach every recipient byte for byte (the shared answer): a quoted paragraph. */
export function textBlock(text: string): FollowUpTable {
  const t = text.trim()
  return {
    text: t,
    html: `<blockquote style="margin:0 0 0 8px;padding-left:8px;border-left:3px solid #d8dde6">${escapeHtml(t).replace(/\n/g, '<br>')}</blockquote>`,
  }
}

const SLOT = (k: string) => `⟦${k}⟧`

/**
 * Fill one follow-up. `tables` are placeholders replaced by a table (text and HTML forms); `optional` placeholders
 * may be empty and then leave no blank line behind. The subject follows the thread when the original is known.
 */
export function buildFollowUpEmail(i: {
  subjectTemplate: string
  bodyTemplate: string
  originalSubject: string | null
  values: Readonly<Record<string, string | number | null | undefined>>
  tables?: Readonly<Record<string, FollowUpTable>>
  optional?: readonly string[]
}): FollowUpEmail {
  const tables = i.tables ?? {}
  const optional = new Set(i.optional ?? [])
  const values: Record<string, string | number | null | undefined> = { ...i.values }
  for (const k of Object.keys(tables)) values[k] = SLOT(k)
  const subjectFill = fillTemplate(i.subjectTemplate, {
    ...values,
    original_subject: i.originalSubject?.replace(/^\s*((re|aw|sv|fwd?)\s*:\s*)+/i, '') ?? '',
  })
  const subject = i.originalSubject ? replySubject(i.originalSubject) : subjectFill.text
  const filled = fillTemplate(i.bodyTemplate, values)
  const missing = [
    ...(i.originalSubject ? [] : subjectFill.missing),
    ...filled.missing.filter((m) => !optional.has(m)),
  ]
  let body = filled.text
  for (const k of optional) body = body.replace(new RegExp(`\\{${k}\\}\\n?`, 'g'), '')
  body = body.replace(/\n{3,}/g, '\n\n').trim()
  let bodyText = body
  for (const [k, t] of Object.entries(tables)) bodyText = bodyText.split(SLOT(k)).join(t.text)
  const paragraphs = (s: string) =>
    s
      .split(/\n{2,}/)
      .filter((p) => p.trim())
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
      .join('')
  // Split on every table slot, keeping which table each gap held.
  const parts = body.split(/⟦([a-z_]+)⟧/)
  const bodyHtml = parts
    .map((p, idx) => (idx % 2 === 1 ? (tables[p]?.html ?? '') : paragraphs(p)))
    .join('')
  return { subject, bodyText, bodyHtml, missing: [...new Set(missing)] }
}

/** "2 lines" · "1 line" */
export const lineCountWords = (n: number) => `${n} line${n === 1 ? '' : 's'}`

/** "13 November" */
export function longDate(isoDay: string): string {
  const [y, m, d] = isoDay.slice(0, 10).split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y!, m! - 1, d!)))
}
