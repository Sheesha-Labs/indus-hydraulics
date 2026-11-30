import { describe, expect, it } from 'vitest'
import { buildRfqEmail, internalLineRef, lineNote, linesText, type RfqEmailInput } from '.'

/** S12-T04 · the RFQ email to one supplier (neutral fixtures). */
const templates = {
  subject: 'RFQ {rfq_ref} — {group_name} · {line_count} lines · reply by {reply_by}',
  subjectSingleLine: 'RFQ {rfq_ref} — {first_line} — {qty} {uom}',
  cover:
    '{salutation}\n\n{opener}\n{zh_line}\n\nPlease quote:\n\n{lines_table}\n\n- unit price and total in {currency};\n- {port_line}\n- validity {validity_days} days.\n{alternative_make_line}\n{target_price_line}\n\nReply by {reply_by}, ref {rfq_ref}.',
  zhLine: '欢迎以英文或中文回复报价。',
}
const line = (position: number, over: Partial<RfqEmailInput['lines'][number]> = {}) => ({
  position,
  internalRef: internalLineRef('ENQ-2026-0444', position),
  partNo: '6316-C3',
  description: 'Deep groove ball bearing',
  qty: '40',
  uom: 'pcs',
  make: 'Any approved',
  ...over,
})
const base: RfqEmailInput = {
  templates,
  rfqRef: 'IH-RFQ-2611-P04',
  groupName: 'Bearings',
  round: 1,
  replyBy: '27 Nov',
  currency: 'AED',
  askPort: false,
  validityDays: 45,
  askAlternativeMake: false,
  showTargetPrice: false,
  language: 'en',
  salutation: 'Dear Sir/Madam,',
  opener: 'We are an industrial and oilfield equipment supplier based in Dubai.',
  lines: [line(1), line(2, { partNo: null, description: 'Taper roller', qty: '24' })],
}

describe('buildRfqEmail', () => {
  it('UAE supplier: AED, no port line; the table as text and HTML; nothing missing', () => {
    const e = buildRfqEmail(base)
    expect(e.subject).toBe('RFQ IH-RFQ-2611-P04 — Bearings · 2 lines · reply by 27 Nov')
    expect(e.bodyText).toContain('unit price and total in AED')
    expect(e.bodyText).toContain('- Packed weight and dimensions.')
    expect(e.bodyText).not.toContain('port of loading')
    expect(e.bodyText).toContain(
      '1. 0444-01 · 6316-C3 · Deep groove ball bearing · 40 pcs · Make: Any approved'
    )
    expect(e.bodyText).toContain('2. 0444-02 · Taper roller · 24 pcs')
    expect(e.bodyHtml).toContain('<table')
    expect(e.bodyHtml).toContain(
      '<td style="border:1px solid #d8dde6;padding:6px 8px;text-align:left;vertical-align:top">0444-01</td>'
    )
    expect(e.missing).toEqual([])
    expect(e.bodyText).not.toMatch(/\{[a-z_]+\}/)
  })

  it('JP supplier: JPY with the port line; the Chinese line only when chosen', () => {
    const e = buildRfqEmail({ ...base, currency: 'JPY', askPort: true })
    expect(e.bodyText).toContain('Incoterm and port of loading')
    expect(e.bodyText).not.toContain('欢迎')
    expect(buildRfqEmail({ ...base, language: 'en_zh' }).bodyText).toContain(
      '欢迎以英文或中文回复报价。'
    )
  })

  it('never prints a target price on round 1; prints it from round 2 when asked', () => {
    expect(buildRfqEmail({ ...base, showTargetPrice: true }).bodyText).not.toContain('target price')
    expect(buildRfqEmail({ ...base, showTargetPrice: true, round: 2 }).bodyText).toContain(
      'A target price is available'
    )
    expect(buildRfqEmail({ ...base, askAlternativeMake: true }).bodyText).toContain(
      'alternative make'
    )
  })

  it('one line: the single-line subject', () => {
    expect(buildRfqEmail({ ...base, lines: [line(1)] }).subject).toBe(
      'RFQ IH-RFQ-2611-P04 — 6316-C3 Deep groove ball bearing — 40 pcs'
    )
    expect(buildRfqEmail({ ...base, lines: [line(1, { partNo: null })] }).subject).toBe(
      'RFQ IH-RFQ-2611-P04 — Deep groove ball bearing — 40 pcs'
    )
  })

  it('reports a placeholder with no value; escapes HTML', () => {
    const e = buildRfqEmail({ ...base, opener: '', salutation: 'Dear <b>Team</b>,' })
    expect(e.missing).toEqual(['opener'])
    expect(e.bodyHtml).toContain('Dear &lt;b&gt;Team&lt;/b&gt;,')
    expect(buildRfqEmail({ ...base, lines: [] }).subject).toContain('RFQ IH-RFQ-2611-P04')
  })

  it('internal refs: last four ENQ digits and a two-digit line', () => {
    expect(internalLineRef('ENQ-2026-0444', 1)).toBe('0444-01')
    expect(internalLineRef('ENQ-26', 12)).toBe('0026-12')
    expect(linesText([line(3, { partNo: null })])).toBe(
      '3. 0444-03 · Deep groove ball bearing · 40 pcs · Make: Any approved'
    )
  })
})

describe('the equivalents note under a line (S13-T06)', () => {
  const line = {
    position: 4,
    internalRef: '0444-04',
    partNo: 'XCKJ110541',
    description: 'Limit switch',
    qty: '6',
    uom: 'pcs',
    make: 'Telemecanique',
  }
  it('prints each decision', () => {
    expect(
      linesText([
        { ...line, equivalents: 'exact_only', doNotOffer: ['XCKJ110541H29', 'XCKJ10541'] },
      ])
    ).toBe(
      '4. 0444-04 · XCKJ110541 · Limit switch · 6 pcs · Make: Telemecanique\n   No alternatives, please.\n   Do not offer: XCKJ110541H29, XCKJ10541'
    )
    expect(lineNote({ equivalents: 'equivalents_allowed' })).toEqual([
      'Equivalents may be offered as alternatives.',
    ])
    expect(lineNote({ equivalents: 'unknown' })).toEqual([])
  })
})
