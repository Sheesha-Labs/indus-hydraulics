import { describe, expect, it } from 'vitest'
import { bidValidUntilOf, validityAgainstTender } from './doc-validity'
import {
  evidenceLabel,
  REQUIREMENT_GROUP,
  requirementKey,
  shortDocName,
  sourceLabel,
  summaryLine,
} from './requirements'

describe('requirements', () => {
  it('maps the stored categories to the four display groups', () => {
    expect(REQUIREMENT_GROUP).toEqual({
      commercial: 'Commercial',
      technical: 'Technical',
      form: 'Documents',
      submission: 'Documents',
      approved_makes: 'Compliance',
      other: 'Compliance',
    })
  })

  it('writes the summary line (board 173) and pluralises one', () => {
    const rows = [
      ...Array.from({ length: 4 }, () => ({ status: 'ready' })),
      ...Array.from({ length: 3 }, () => ({ status: 'missing' })),
      { status: 'not_applicable' },
    ] as Array<{ status: 'ready' | 'missing' | 'not_applicable' }>
    expect(summaryLine(rows)).toBe('8 requirements · 4 ready · 3 missing · 1 not applicable')
    expect(summaryLine([{ status: 'in_progress' }])).toBe('1 requirement · 1 in progress')
    expect(summaryLine([])).toBe('0 requirements')
  })

  it('evidence words', () => {
    expect(evidenceLabel('supplier_certificates')).toBe('Supplier certs')
    expect(evidenceLabel('approved_makes')).toBe('See Approved makes')
    expect(evidenceLabel('company_document', true)).toBe('Ready')
    expect(evidenceLabel('none')).toBe('—')
    expect(evidenceLabel(null)).toBe('—')
  })

  it('a re-read finds the same requirement whatever the punctuation or case', () => {
    expect(requirementKey('technical', 'API 6A, PSL-2 for wellhead parts.')).toBe(
      requirementKey('technical', 'api 6a psl 2 for wellhead parts')
    )
    expect(requirementKey('technical', 'x')).not.toBe(requirementKey('commercial', 'x'))
  })

  it('short document names and source labels', () => {
    expect(shortDocName('Annex_B_Technical.pdf', false)).toBe('Annex B')
    expect(shortDocName('Tender-Forms.docx', false)).toBe('Forms')
    expect(shortDocName('ITB main document.pdf', true)).toBe('Tender')
    expect(shortDocName('Addendum 2.pdf', false)).toBe('Addendum 2')
    expect(shortDocName('appendix c.xlsx', false)).toBe('Appendix C')
    expect(sourceLabel('Tender', 4)).toBe('Tender p.4')
    expect(sourceLabel('Annex D', null)).toBe('Annex D')
  })
})

describe('company documents against the tender', () => {
  const base = { closingDate: '2025-11-20', bidValidUntil: '2026-02-18', bidValidityDays: 90 }
  it('valid through the window', () => {
    expect(validityAgainstTender({ ...base, expiresAt: '2027-03-04' }).status).toBe('valid')
  })
  it('lapses during the 90-day validity (board 173 ISO 9001)', () => {
    const r = validityAgainstTender({ ...base, expiresAt: '2025-11-30' })
    expect(r).toEqual({
      status: 'lapses_during_validity',
      sentence: 'valid at closing but lapses during the 90-day validity',
      daysAfterClosing: 10,
    })
  })
  it('expired at closing', () => {
    expect(validityAgainstTender({ ...base, expiresAt: '2025-11-19' })).toMatchObject({
      status: 'expired_at_closing',
      daysAfterClosing: -1,
    })
  })
  it('no expiry', () => {
    expect(validityAgainstTender({ ...base, expiresAt: null }).status).toBe('no_expiry')
  })
  it('bid validity end from closing plus days when not stored', () => {
    expect(bidValidUntilOf('2025-11-20', null, 90)).toBe('2026-02-18')
    expect(bidValidUntilOf('2025-11-20', '2026-01-01', 90)).toBe('2026-01-01')
    expect(bidValidUntilOf('2025-11-20', null, null)).toBeNull()
  })
})
