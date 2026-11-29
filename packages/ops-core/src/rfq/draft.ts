import { fillTemplate } from '../sending/templates'

/**
 * The RFQ email to one supplier (S12-T04, board 135; lifted from the website's procurement/rfq-draft.ts and
 * adapted). Wording comes from DB templates; code fills placeholders and builds the line table. The inputs are
 * supplier-safe by type: a line has our internal ref, the manufacturer part number, the cleaned description, the
 * quantity and the make — there is no field a client's name, item code, site or ENQ ref could travel in.
 */
export interface RfqEmailLine {
  position: number
  /** "0444-01" */
  internalRef: string
  /** The manufacturer part number, never the client's item code. */
  partNo: string | null
  /** supplier_rfq_line.sentDescription */
  description: string
  qty: string
  uom: string
  /** The make asked, or "Any approved". */
  make: string
}

export interface RfqEmailTemplates {
  subject: string
  subjectSingleLine: string
  cover: string
  zhLine: string
}

export interface RfqEmailInput {
  templates: RfqEmailTemplates
  rfqRef: string
  groupName: string
  round: number
  replyBy: string
  currency: string
  askPort: boolean
  validityDays: number
  askAlternativeMake: boolean
  showTargetPrice: boolean
  language: 'en' | 'en_zh'
  salutation: string
  opener: string
  lines: readonly RfqEmailLine[]
}

export interface RfqEmail {
  subject: string
  bodyText: string
  bodyHtml: string
  /** Placeholders the templates named that had no value (the draft is not usable until they do). */
  missing: string[]
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The plain-text table: "1. 0444-01 · 6316-C3 · Deep groove ball bearing · 40 pcs · Make: SKF". */
export function linesText(lines: readonly RfqEmailLine[]): string {
  return lines
    .map((l) =>
      [
        `${l.position}. ${l.internalRef}`,
        l.partNo,
        l.description,
        `${l.qty} ${l.uom}`,
        `Make: ${l.make}`,
      ]
        .filter(Boolean)
        .join(' · ')
    )
    .join('\n')
}

function linesHtml(lines: readonly RfqEmailLine[]): string {
  const cell = 'style="border:1px solid #d8dde6;padding:6px 8px;text-align:left;vertical-align:top"'
  const head = ['#', 'Our ref', 'Part number', 'Description', 'Qty', 'Make']
    .map((h) => `<th ${cell}>${h}</th>`)
    .join('')
  const rows = lines
    .map(
      (l) =>
        `<tr><td ${cell}>${l.position}</td><td ${cell}>${escapeHtml(l.internalRef)}</td><td ${cell}>${escapeHtml(l.partNo ?? '—')}</td><td ${cell}>${escapeHtml(l.description)}</td><td ${cell}>${escapeHtml(`${l.qty} ${l.uom}`)}</td><td ${cell}>${escapeHtml(l.make)}</td></tr>`
    )
    .join('')
  return `<table style="border-collapse:collapse;font-size:13px"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`
}

export function buildRfqEmail(i: RfqEmailInput): RfqEmail {
  const first = i.lines[0]
  const subjectTpl = i.lines.length === 1 ? i.templates.subjectSingleLine : i.templates.subject
  const subject = fillTemplate(subjectTpl, {
    rfq_ref: i.rfqRef,
    group_name: i.groupName,
    line_count: i.lines.length,
    reply_by: i.replyBy,
    first_line: first
      ? first.partNo
        ? `${first.partNo} ${first.description}`
        : first.description
      : '',
    qty: first?.qty ?? '',
    uom: first?.uom ?? '',
  })
  const values = {
    salutation: i.salutation,
    opener: i.opener,
    zh_line: i.language === 'en_zh' ? i.templates.zhLine : '',
    currency: i.currency,
    port_line: i.askPort
      ? 'Incoterm and port of loading, packed weight and dimensions.'
      : 'Packed weight and dimensions.',
    validity_days: i.validityDays,
    // A target price is never shown on round 1, whatever the toggle says.
    alternative_make_line: i.askAlternativeMake
      ? 'An alternative make is acceptable if equivalent; please name it.'
      : '',
    target_price_line:
      i.showTargetPrice && i.round > 1 ? 'A target price is available on request.' : '',
    reply_by: i.replyBy,
    rfq_ref: i.rfqRef,
    lines_table: '\u0000LINES\u0000',
  }
  const optional = new Set(['zh_line', 'alternative_make_line', 'target_price_line'])
  const filled = fillTemplate(i.templates.cover, values)
  const missing = [...subject.missing, ...filled.missing.filter((m) => !optional.has(m))]
  // Optional lines left empty leave no blank line behind.
  const body = filled.text
    .replace(/\{(zh_line|alternative_make_line|target_price_line)\}\n?/g, '')
    .replace(/\n{3,}/g, '\n\n')
  const bodyText = body.replace('\u0000LINES\u0000', linesText(i.lines))
  const bodyHtml = body
    .split('\u0000LINES\u0000')
    .map((part) =>
      part
        .split(/\n{2,}/)
        .filter((p) => p.trim())
        .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
        .join('')
    )
    .join(linesHtml(i.lines))
  return { subject: subject.text, bodyText, bodyHtml, missing: [...new Set(missing)] }
}
