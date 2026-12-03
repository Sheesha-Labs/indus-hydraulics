import { describe, expect, it } from 'vitest'
import { briefSubject, buildBriefModel, countOf, kindOf, refIn } from './brief'

const cards = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `a${i}`,
    ref: `ENQ-2026-000${i}`,
    family: 'Quotations',
  }))

describe('the brief model (board 179)', () => {
  it('keeps refs, fixed kinds and counts only', () => {
    const m = buildBriefModel({
      needsTotal: 7,
      cards: cards(7),
      cameIn: [
        {
          key: 'enquiry.created',
          title: '3 enquiries created',
          sub: 'ENQ-2026-0009 · Sample Client LLC · 2 lines',
        },
        { key: 'mail.client:1', title: 'Reply from Sample Client LLC' },
      ],
      done: [{ key: 'assistant.done:9', title: '4 RFQs sent' }],
      late: [
        { key: 'task:1', title: 'Call Sample Client LLC about ENQ-2026-0004', href: '/tasks' },
      ],
    })
    expect(m.needsYou.count).toBe(7)
    expect(m.needsYou.items).toHaveLength(5)
    expect(m.needsYou.items[0]).toEqual({
      kind: 'Quotations',
      ref: 'ENQ-2026-0000',
      action: 'Review',
      path: '/review?card=a0',
    })
    expect(m.cameIn).toEqual([
      { kind: 'New enquiries', count: 3 },
      { kind: 'Client emails', count: 1 },
    ])
    expect(m.doneForYou).toEqual([{ kind: 'Done by the Assistant', count: 4 }])
    expect(m.late.items).toEqual([
      { kind: 'Tasks overdue', ref: 'ENQ-2026-0004', action: 'Open', path: '/tasks' },
    ])
    expect(JSON.stringify(m)).not.toMatch(/Sample Client/)
  })

  it('says zero, one and many in the subject', () => {
    expect(briefSubject(4, 0, 'morning')).toBe('Thursday brief · nothing needs you')
    expect(briefSubject(4, 1, 'morning')).toBe('Thursday brief · 1 thing needs you')
    expect(briefSubject(1, 12, 'evening')).toBe('Monday summary · 12 things need you')
  })

  it('reads refs, kinds and counts', () => {
    expect(refIn('Quote INDUS/Q261155 for x')).toBe('INDUS/Q261155')
    expect(refIn('nothing here', null)).toBeNull()
    expect(kindOf('task:9')).toBe('Tasks overdue')
    expect(kindOf('something.new')).toBe('Other')
    expect(countOf('12 emails')).toBe(12)
    expect(countOf('A reply')).toBe(1)
  })

  it('keeps a path a console path', () => {
    const m = buildBriefModel({
      needsTotal: 0,
      cards: [],
      cameIn: [],
      done: [],
      late: [{ key: 'x', title: 'Late', href: 'https://elsewhere.example/' }],
    })
    expect(m.late.items[0]!.path).toBe('/today')
  })
})
