import { describe, expect, it } from 'vitest'
import { buildFollowUpEmail, linesTable, longDate, textBlock } from './followups'

const LINES = [
  {
    position: 1,
    internalRef: '0444-04',
    partNo: 'XCKJ110541',
    description: 'Limit switch',
    qty: '6',
    uom: 'pcs',
    make: 'Any approved',
  },
  {
    position: 2,
    internalRef: '0444-05',
    partNo: 'ZCKD21',
    description: 'Roller lever',
    qty: '6',
    uom: 'pcs',
    make: 'Any approved',
  },
]

describe('follow-up emails in the RFQ thread', () => {
  it('keeps the thread subject with a single Re: and fills the lines table', () => {
    const e = buildFollowUpEmail({
      subjectTemplate: 'RE: RFQ {rfq_ref} — {group_name}',
      bodyTemplate:
        '{salutation}\n\nA short follow-up on our RFQ {rfq_ref} of {sent_date} for {group_name} ({line_count}, below). {price_line}\n\n{lines_table}',
      originalSubject: 'Re: RE: RFQ IH-RFQ-2611-P06 — Limit switches · 2 lines',
      values: {
        salutation: 'Dear Sir or Madam,',
        rfq_ref: 'IH-RFQ-2611-P06',
        sent_date: longDate('2026-11-13'),
        group_name: 'limit switches',
        line_count: '2 lines',
        price_line: 'A price for either line would help.',
      },
      tables: { lines_table: linesTable(LINES) },
    })
    expect(e.missing).toEqual([])
    expect(e.subject).toBe('Re: RFQ IH-RFQ-2611-P06 — Limit switches · 2 lines')
    expect(e.bodyText).toContain(
      'A short follow-up on our RFQ IH-RFQ-2611-P06 of 13 November for limit switches (2 lines, below).'
    )
    expect(e.bodyText).toContain('1. 0444-04 · XCKJ110541 · Limit switch · 6 pcs')
    expect(e.bodyHtml).toContain('<table')
    expect(e.bodyHtml.indexOf('<table')).toBeGreaterThan(e.bodyHtml.indexOf('A short follow-up'))
  })

  it('uses the template subject when there is no thread, and reports what is missing', () => {
    const e = buildFollowUpEmail({
      subjectTemplate: 'RE: RFQ {rfq_ref}',
      bodyTemplate: '{salutation}\n\n{reason_sentence} Thank you for your time on {rfq_ref}.',
      originalSubject: null,
      values: { salutation: 'Dear Ms Lin,', rfq_ref: 'IH-RFQ-2611-P08' },
    })
    expect(e.subject).toBe('RE: RFQ IH-RFQ-2611-P08')
    expect(e.missing).toEqual(['reason_sentence'])
  })

  it('drops an empty optional line without leaving a gap', () => {
    const e = buildFollowUpEmail({
      subjectTemplate: '',
      bodyTemplate: '{salutation}\n\nPlease note:\n\n{answer_block}\n\n{requote_line}\n\nThanks',
      originalSubject: 'RFQ IH-RFQ-2609-P07',
      values: { salutation: 'Dear Mr Ferri,' },
      tables: {
        answer_block: textBlock('Line 1: NACE MR0175 required, sour service. B7M bolting.'),
      },
      optional: ['requote_line'],
    })
    expect(e.missing).toEqual([])
    expect(e.bodyText).toBe(
      'Dear Mr Ferri,\n\nPlease note:\n\nLine 1: NACE MR0175 required, sour service. B7M bolting.\n\nThanks'
    )
    expect(e.bodyHtml).toContain('<blockquote')
  })

  it('the same block gives the same bytes to every recipient', () => {
    const block = textBlock('Line 1: B7M bolting.')
    const mk = (s: string) =>
      buildFollowUpEmail({
        subjectTemplate: '',
        bodyTemplate: '{salutation}\n\n{answer_block}',
        originalSubject: 'RFQ X',
        values: { salutation: s },
        tables: { answer_block: block },
      })
    const a = mk('Dear A,')
    const b = mk('Dear B,')
    expect(a.bodyText.split('\n\n')[1]).toBe(b.bodyText.split('\n\n')[1])
    expect(a.bodyHtml.replace('Dear A,', '')).toBe(b.bodyHtml.replace('Dear B,', ''))
  })
})
