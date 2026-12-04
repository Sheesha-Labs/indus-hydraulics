import { describe, expect, it } from 'vitest'
import {
  completeness,
  deriveItems,
  downloadDecision,
  buyerScheduleColumns,
  type BidReq,
} from './bid-pack'

const req = (over: Partial<BidReq>): BidReq => ({
  id: 'r',
  category: 'commercial',
  text: 'x',
  status: 'missing',
  evidenceKind: null,
  ...over,
})

describe('bid pack items', () => {
  const requirements: BidReq[] = [
    req({
      id: 'p',
      text: 'Priced schedule in Annex C format',
      status: 'ready',
      evidenceKind: 'bid_pack',
    }),
    req({
      id: 't1',
      category: 'technical',
      text: 'API 6A PSL 2',
      evidenceKind: 'supplier_certificates',
    }),
    req({
      id: 't2',
      category: 'technical',
      text: 'EN 10204 3.1',
      status: 'ready',
      evidenceKind: 'supplier_certificates',
    }),
    req({
      id: 'c1',
      category: 'other',
      text: 'Trade licence',
      status: 'ready',
      evidenceKind: 'company_document',
    }),
    req({
      id: 'f3',
      category: 'form',
      text: 'Form F-3 · Bidder declaration',
      evidenceKind: 'signed_by_owner',
    }),
    req({
      id: 'f7',
      category: 'form',
      text: 'Form F-7 · Local content',
      status: 'not_applicable',
      evidenceKind: 'signed_by_owner',
    }),
  ]
  const items = deriveItems({
    requirements,
    deviations: 2,
    pricing: { state: 'approved', lines: 11 },
    scheduleName: 'Annex C.xlsx',
    bidBondRequired: false,
  })

  it('derives the board 176 items from the requirements', () => {
    expect(items.map((i) => [i.kind, i.label, i.status, i.missingCount])).toEqual([
      ['priced_schedule', 'Priced schedule · Annex C.xlsx', 'ready', 0],
      ['compliance_statement', 'Compliance statement', 'ready', 0],
      ['deviation_list', 'Deviation list', 'ready', 0],
      ['technical_documents', 'Technical documents', 'in_progress', 1],
      ['company_documents', 'Company documents', 'ready', 0],
      ['form', 'Form F-3 · Bidder declaration', 'missing', 1],
      ['form', 'Form F-7 · Local content', 'not_applicable', 0],
    ])
    expect(items[0]!.detail).toBe('Filled from Pricing · 11 lines')
    expect(items[0]!.requirementIds).toEqual(['p'])
  })

  it('a draft quotation leaves the schedule missing; a bid bond is an item', () => {
    const d = deriveItems({
      requirements: [],
      deviations: 0,
      pricing: { state: 'draft', lines: 3 },
      scheduleName: null,
      bidBondRequired: true,
    })
    expect(d.map((i) => [i.kind, i.status, i.detail])).toEqual([
      ['priced_schedule', 'missing', 'Waiting for approved pricing'],
      ['compliance_statement', 'ready', 'Full compliance'],
      ['other', 'missing', 'Bank guarantee as the tender asks'],
    ])
  })

  it('completeness and the incomplete-pack rule', () => {
    const states = items.map((i) => ({ ...i, stale: false, required: true }))
    const c = completeness(states)
    expect(c.missing).toEqual([
      { label: 'Technical documents', reason: '1 missing' },
      { label: 'Form F-3 · Bidder declaration', reason: 'Signed by the Owner' },
    ])
    expect(downloadDecision('warn', c)).toMatchObject({ allowed: true, reason: null })
    expect(downloadDecision('warn', c).confirmText).toMatch(
      /^The pack is not complete: Technical documents \(1 missing\)/
    )
    expect(downloadDecision('block', c)).toMatchObject({ allowed: false, confirmText: null })
    const done = completeness(states.map((s) => ({ ...s, status: 'ready' as const })))
    expect(downloadDecision('block', done)).toEqual({
      allowed: true,
      confirmText: null,
      reason: null,
    })
  })

  it('stale items keep the pack incomplete', () => {
    const c = completeness([
      { label: 'Priced schedule', status: 'ready', missingCount: 0, stale: true, required: true },
    ])
    expect(c).toEqual({ ready: false, missing: [], stale: ['Priced schedule'] })
  })
})

describe('schedule columns', () => {
  it('finds the item and price columns by their headers', () => {
    expect(
      buyerScheduleColumns([
        ['SAMPLE BUYER CO · SCHEDULE OF PRICES'],
        [
          'Item',
          'Description',
          'Qty',
          'Unit price (AED)',
          'Total (AED)',
          'Make',
          'Delivery (weeks)',
        ],
      ])
    ).toEqual({ headerRow: 1, item: 0, unitPrice: 3, total: 4, make: 5, delivery: 6 })
  })
  it('never guesses: no unit price column → null', () => {
    expect(buyerScheduleColumns([['Item', 'Description', 'Qty']])).toBeNull()
  })
})
