import { describe, expect, it } from 'vitest'
import { importConfidence } from './confidence'
import { bareAddress, exclusionSummary, importExclusionsSchema, isExcluded } from './exclusions'
import { addSample, estimateFinish, overallPercent, type StageProgress } from './progress'
import { stagePlan, stageSources, toHistoryMonths } from './stage-plan'

describe('stagePlan', () => {
  it('all sources: six stages in board 117 order', () => {
    expect(
      stagePlan([
        'gmail_sales',
        'gmail_purchase',
        'zoho_books',
        'legacy_admin',
        'uploaded_files',
      ]).map((s) => s.label)
    ).toEqual([
      'Reading mail',
      'Finding companies',
      'Finding enquiries',
      'Reading attachments',
      'Matching Zoho',
      'Ready to review',
    ])
  })
  it.each([
    [['zoho_books'], ['matching_zoho', 'ready_to_review']],
    [
      ['legacy_admin'],
      ['finding_companies', 'finding_enquiries', 'reading_attachments', 'ready_to_review'],
    ],
    [['uploaded_files'], ['reading_attachments', 'ready_to_review']],
    [
      ['gmail_purchase'],
      [
        'reading_mail',
        'finding_companies',
        'finding_enquiries',
        'reading_attachments',
        'ready_to_review',
      ],
    ],
    [[], []],
  ] as const)('sources %j → %j', (sources, keys) => {
    expect(stagePlan(sources).map((s) => s.key)).toEqual(keys)
  })
  it('a legacy delta reads only the old admin', () => {
    expect(
      stagePlan(['gmail_sales', 'legacy_admin', 'zoho_books'], 'legacy_delta').map((s) => s.key)
    ).toEqual(['finding_companies', 'finding_enquiries', 'reading_attachments', 'ready_to_review'])
    expect(stageSources('reading_attachments', ['gmail_sales', 'uploaded_files'])).toEqual([
      'gmail_sales',
      'uploaded_files',
    ])
  })
})

describe('progress', () => {
  const stages = (mail: number): StageProgress[] => [
    { key: 'reading_mail', status: 'running', done: mail, total: 1000 },
    { key: 'finding_companies', status: 'queued', done: 0, total: null },
    { key: 'ready_to_review', status: 'queued', done: 0, total: null },
  ]
  it('weights stages (mail 35 of 55 here)', () => {
    expect(overallPercent(stages(0))).toBe(0)
    expect(overallPercent(stages(500))).toBe(31)
    expect(overallPercent(stages(1000))).toBe(63)
    expect(overallPercent(stages(1000).map((s) => ({ ...s, status: 'done' as const })))).toBe(100)
  })
  it('never says 100 before every stage is done', () => {
    expect(overallPercent([{ key: 'ready_to_review', status: 'running', done: 1, total: 1 }])).toBe(
      99
    )
  })
  it('ETA from the last ten minutes of throughput; none in the first ten minutes', () => {
    const t0 = 1_000_000
    const samples = [
      { at: t0 + 11 * 60_000, pct: 20 },
      { at: t0 + 16 * 60_000, pct: 25 },
      { at: t0 + 21 * 60_000, pct: 30 },
    ]
    expect(estimateFinish(samples, t0 + 5 * 60_000, t0)).toBeNull()
    // 10 points in 10 minutes → 70 points left → 70 minutes.
    expect(estimateFinish(samples, t0 + 21 * 60_000, t0)).toBe(t0 + 21 * 60_000 + 70 * 60_000)
    expect(estimateFinish([{ at: t0 + 21 * 60_000, pct: 30 }], t0 + 21 * 60_000, t0)).toBeNull()
    expect(
      estimateFinish(
        [
          { at: t0 + 12 * 60_000, pct: 30 },
          { at: t0 + 21 * 60_000, pct: 30 },
        ],
        t0 + 21 * 60_000,
        t0
      )
    ).toBeNull()
  })
  it('keeps one sample a minute for an hour', () => {
    let s = addSample([], { at: 0, pct: 1 })
    s = addSample(s, { at: 30_000, pct: 2 })
    expect(s).toEqual([{ at: 30_000, pct: 2 }])
    s = addSample(s, { at: 100_000, pct: 3 })
    s = addSample(s, { at: 4_000_000, pct: 9 })
    expect(s).toEqual([{ at: 4_000_000, pct: 9 }])
  })
})

describe('importConfidence', () => {
  it.each([
    [{ zohoId: true, domainMatch: true }, 'sure'],
    [{ sourcesAgree: 3 }, 'likely'],
    [{ sourcesAgree: 3, domainMatch: true }, 'sure'],
    [{ domainMatch: true, signatureEvidence: true, poOrInvoiceSeen: true }, 'sure'],
    [{ domainMatch: true }, 'likely'],
    [{}, 'unsure'],
    [{ zohoId: true, sourcesAgree: 3, conflicting: true }, 'unsure'],
    [{ zohoId: true, domainMatch: true, personalDomain: true }, 'likely'],
    [{ zohoId: true, sourcesAgree: 3, flagged: true }, 'likely'],
  ] as const)('%j → %s', (checks, level) => {
    expect(importConfidence(checks)).toBe(level)
  })
})

describe('exclusions', () => {
  const x = importExclusionsSchema.parse({
    senderRules: [
      { kind: 'domain', value: 'news.example' },
      { kind: 'address', value: 'alerts@bank.example' },
      { kind: 'label', value: 'CATEGORY_PROMOTIONS' },
      { kind: 'listId', value: 'offers.list' },
    ],
    neverImport: ['Family@Home.Example'],
    neverImportDomains: ['private.example'],
  })
  it('never-import matches any participant, before sender rules', () => {
    expect(
      isExcluded({ from: 'Buyer <b@client.example>', cc: ['family@home.example'] }, x)
    ).toEqual({ excluded: true, why: 'never_import' })
    expect(isExcluded({ from: 'x@private.example' }, x)).toEqual({
      excluded: true,
      why: 'never_import',
    })
  })
  it.each([
    [{ from: 'promo@mail.news.example' }, 'domain'],
    [{ from: 'Bank <alerts@bank.example>' }, 'address'],
    [{ from: 'a@shop.example', labelIds: ['category_promotions'] }, 'label'],
    [{ from: 'a@shop.example', listId: '<offers.list.shop.example>' }, 'listId'],
  ] as const)('%j skipped by %s', (h, rule) => {
    expect(isExcluded(h, x)).toEqual({ excluded: true, why: 'sender', rule })
  })
  it('a client thread is not excluded', () => {
    expect(isExcluded({ from: 'buyer@client.example', to: ['sales@indus.example'] }, x)).toEqual({
      excluded: false,
    })
    expect(exclusionSummary(x)).toEqual({ rules: 4, neverImport: 2 })
    expect(bareAddress('Name <A@B.example>')).toBe('a@b.example')
    expect(bareAddress('not an address')).toBeNull()
  })
})

describe('toHistoryMonths', () => {
  it('keeps 3, 12 and 24; anything else reads 12', () => {
    expect([3, 12, 24, '3', '24'].map(toHistoryMonths)).toEqual([3, 12, 24, 3, 24])
    expect([0, 6, 36, null, undefined, 'x'].map(toHistoryMonths)).toEqual([12, 12, 12, 12, 12, 12])
  })
})
