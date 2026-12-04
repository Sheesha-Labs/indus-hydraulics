import { describe, expect, it, vi } from 'vitest'
import type { SourceSpanDraft } from '@indus/ops-ai'

vi.mock('server-only', () => ({}))
const { verifyRows } = await import('./tender-requirements')

const span = (resolved: SourceSpanDraft['resolved'], page = 4): SourceSpanDraft => ({
  field: 'requirement.0',
  sourceKind: 'pdf',
  sourceId: 'f',
  page,
  sheet: null,
  cellRef: null,
  charStart: null,
  charEnd: null,
  bbox: null,
  quote: 'q',
  resolved,
  textHash: null,
})

const row = (over: Record<string, unknown> = {}) => ({
  category: 'commercial' as const,
  text: 'Bid validity 90 days',
  quote: 'Bids shall remain valid for 90 days',
  page: 4,
  sheet: '',
  cellRef: '',
  evidenceKind: 'bid_pack' as const,
  companyDocumentKind: 'none' as const,
  commodity: '',
  approvedMakes: [] as string[],
  unsure: '',
  options: [] as string[],
  ...over,
})

const input = {
  closingDate: '2025-11-20',
  bidValidUntil: '2026-02-18',
  bidValidityDays: 90,
  companyDocs: [
    { id: 'iso', kind: 'iso_certificate', title: 'ISO 9001 certificate', expiresAt: '2025-11-30' },
    { id: 'tl', kind: 'trade_licence', title: 'Trade licence', expiresAt: '2027-03-04' },
  ],
}

describe('tender requirements · verify', () => {
  it('a resolved quote is written; a bid-pack demand is ready and Sure', () => {
    const v = verifyRows([row()], [span('exact')], input)
    expect(v.questions).toEqual([])
    expect(v.rows[0]).toMatchObject({ status: 'ready', confidence: 'sure', page: 4 })
  })

  it('an unresolved quote or an unsure row is a question, never a row', () => {
    const v = verifyRows(
      [
        row(),
        row({
          text: 'Form F-7 local content',
          category: 'form',
          unsure: 'Does F-7 apply?',
          options: ['Yes', 'No'],
        }),
      ],
      [span('unresolved'), span('exact')],
      input
    )
    expect(v.rows).toEqual([])
    expect(v.questions.map((q) => q.question)).toEqual([
      expect.stringMatching(/^Could not find/),
      'Does F-7 apply?',
    ])
    expect(v.questions[1]!.options).toEqual(['Yes', 'No'])
  })

  it('a company document on file is ready; one that lapses in the validity says so', () => {
    const v = verifyRows(
      [
        row({
          category: 'other',
          text: 'Valid trade licence',
          evidenceKind: 'company_document',
          companyDocumentKind: 'trade_licence',
        }),
        row({
          category: 'other',
          text: 'ISO 9001 certificate',
          evidenceKind: 'company_document',
          companyDocumentKind: 'iso_certificate',
        }),
        row({ category: 'technical', text: 'API 6A PSL 2', evidenceKind: 'supplier_certificates' }),
      ],
      [span('exact'), span('exact'), span('page_only')],
      input
    )
    expect(v.rows.map((r) => [r.status, r.complianceDocumentId, r.confidence])).toEqual([
      ['ready', 'tl', 'sure'],
      ['ready', 'iso', 'sure'],
      ['missing', null, 'likely'],
    ])
    expect(v.rows[1]!.note).toBe(
      'ISO 9001 certificate valid at closing but lapses during the 90-day validity'
    )
  })

  it('approved makes keep their list; a guessed evidence kind is Likely', () => {
    const v = verifyRows(
      [
        row({
          category: 'approved_makes',
          text: 'Approved makes for bearings',
          evidenceKind: 'approved_makes',
          commodity: 'bearings',
          approvedMakes: ['Make A', ' Make B '],
        }),
        row({ category: 'form', text: 'Form F-3 bidder declaration', evidenceKind: 'bid_pack' }),
      ],
      [span('exact'), span('fuzzy')],
      input
    )
    expect(v.rows[0]).toMatchObject({
      approvedMakes: ['Make A', 'Make B'],
      commodity: 'bearings',
      confidence: 'sure',
    })
    expect(v.rows[1]!.confidence).toBe('likely')
  })
})
