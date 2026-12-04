import { describe, expect, it } from 'vitest'
import { dedupeLines, lineRanges, remapQuoteLines, type LineLike } from './lines'
import { buildPreview, type EnquiryNode } from './preview'

const line = (
  id: string,
  no: number,
  partKey: string | null,
  qty: string,
  description = 'Ball bearing'
): LineLike => ({
  id,
  no,
  partKey,
  description,
  qty,
  uom: 'pcs',
})
const enq = (id: string, ref: string, over: Partial<EnquiryNode> = {}): EnquiryNode => ({
  id,
  ref,
  clientId: 'c1',
  clientName: 'Sample Client LLC',
  sentQuotations: 0,
  hasOrder: false,
  lines: 3,
  ...over,
})

describe('record operations (board 210)', () => {
  it('keeps a duplicate line once and flags a different quantity', () => {
    const d = dedupeLines(
      [line('s1', 1, '6316C3', '40')],
      [line('m1', 1, '6316C3', '40'), line('m2', 2, '6316C3', '10'), line('m3', 3, null, '1')]
    )
    expect(d.dropped.map((x) => x.line.id)).toEqual(['m1'])
    expect(d.kept.map((x) => x.id)).toEqual(['m2', 'm3'])
    expect(d.flagged.map((x) => x.line.id)).toEqual(['m2'])
  })

  it('remaps quote lines by part, then by description, and leaves weak matches unsure', () => {
    const target = [
      line('t1', 1, '6316C3', '4', 'Deep groove ball bearing 6316 C3'),
      line('t2', 2, null, '2', 'Hydraulic hose assembly 1 inch 2 metres'),
    ]
    const r = remapQuoteLines(
      [
        { id: 'q1', partKey: '6316C3', description: 'x' },
        { id: 'q2', partKey: null, description: 'Hydraulic hose assembly 1 inch 2 metres' },
        { id: 'q3', partKey: null, description: 'Gate valve' },
      ],
      target
    )
    expect(r.map((x) => x.targetLineId)).toEqual(['t1', 't2', null])
    expect(lineRanges([11, 1, 2, 3])).toBe('1–3, 11')
  })

  it('words a merge, and blocks the cases board 210 refuses', () => {
    const from = enq('a', 'ENQ-2026-0002')
    const to = enq('b', 'ENQ-2026-0001', { lines: 11 })
    const dedupe = dedupeLines(
      [line('s1', 1, '6316C3', '40')],
      [
        line('m1', 1, '6316C3', '40', 'Bearing 6316 C3'),
        line('m2', 2, null, '1'),
        line('m3', 3, null, '1'),
      ]
    )
    const p = buildPreview({
      kind: 'merge_enquiries',
      from,
      to,
      dedupe,
      queuedSends: 0,
      clientRefs: ['PO 77'],
      rfqs: ['IH-RFQ-2611-P04'],
    })
    expect(p.moves[0]).toBe('Lines 11 + 3 → 13 (duplicate “Bearing 6316 C3 × 40” kept once)')
    expect(p.closes).toEqual([
      'ENQ-2026-0002 closes as “Merged into ENQ-2026-0001”; links redirect',
    ])
    expect(p.blocks).toEqual([])
    expect(p.finalAfterUndo).toBe(true)
    expect(
      buildPreview({
        kind: 'merge_enquiries',
        from: { ...from, sentQuotations: 1 },
        to: { ...to, sentQuotations: 1 },
        queuedSends: 0,
      }).blocks
    ).toContain('Both enquiries have sent quotations. Link them instead.')
    expect(
      buildPreview({ kind: 'merge_enquiries', from, to: { ...to, clientId: 'c2' }, queuedSends: 0 })
        .blocks
    ).toContain('These enquiries belong to different clients.')
    expect(buildPreview({ kind: 'merge_enquiries', from, to, queuedSends: 1 }).blocks).toContain(
      'Wait until the queued email has gone or undo it first.'
    )
  })

  it('lets a supplier email move between clients, warns for a client email, blocks unsure lines', () => {
    const from = enq('a', 'ENQ-2026-0002')
    const to = enq('b', 'ENQ-2026-0001', { clientId: 'c2', clientName: 'Example Marine' })
    expect(
      buildPreview({ kind: 'move_message', from, to, messageSide: 'supplier', queuedSends: 0 })
        .blocks
    ).toEqual([])
    expect(
      buildPreview({ kind: 'move_message', from, to, messageSide: 'client', queuedSends: 0 })
        .warnings[0]
    ).toMatch(/^Different client/)
    const p = buildPreview({
      kind: 'move_message',
      from,
      to: { ...to, clientId: 'c1' },
      messageSide: 'supplier',
      quotes: [{ ref: 'SQ-77', lines: 4, targetNos: [1, 2, 3, 11], unsure: 1 }],
      queuedSends: 0,
    })
    expect(p.moves).toContain(
      'Captured quote SQ-77 (4 lines remapped to ENQ-2026-0001 lines 1–3, 11)'
    )
    expect(p.blocks).toEqual(['1 line of SQ-77 need a line chosen by hand first.'])
  })

  it('needs at least one line to split and one to stay', () => {
    const from = enq('a', 'ENQ-2026-0002')
    expect(
      buildPreview({ kind: 'split_enquiry', from, splitLines: [], queuedSends: 0 }).blocks
    ).toHaveLength(1)
    expect(
      buildPreview({ kind: 'split_enquiry', from, splitLines: [1, 2, 3], queuedSends: 0 }).blocks
    ).toHaveLength(1)
    expect(
      buildPreview({ kind: 'split_enquiry', from, splitLines: [3], queuedSends: 0 }).blocks
    ).toEqual([])
  })
})
