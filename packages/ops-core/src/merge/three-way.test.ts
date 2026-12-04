import { describe, expect, it } from 'vitest'
import { mergeProposalEdits } from './three-way'

const spec = { replyBy: 'scalar', suppliers: 'set', lines: 'list' } as const

describe('three-way merge of two people’s edits (S36-T03)', () => {
  const base = {
    replyBy: '2026-12-10',
    suppliers: ['a', 'b'],
    lines: [
      { id: '1', qty: 2 },
      { id: '2', qty: 5 },
    ],
  }

  it('takes each side’s own change; a scalar changed differently on both sides conflicts', () => {
    const r = mergeProposalEdits(
      base,
      { ...base, replyBy: '2026-12-11' },
      { ...base, replyBy: '2026-12-12' },
      spec
    )
    expect(r.conflicts).toEqual([
      { path: 'replyBy', base: '2026-12-10', mine: '2026-12-11', theirs: '2026-12-12' },
    ])
    const ok = mergeProposalEdits(base, { ...base, replyBy: '2026-12-11' }, base, spec)
    expect(ok).toEqual({ merged: { ...base, replyBy: '2026-12-11' }, conflicts: [] })
  })

  it('sets take both sides’ adds and removes', () => {
    const r = mergeProposalEdits(
      base,
      { ...base, suppliers: ['a', 'b', 'c'] },
      { ...base, suppliers: ['b', 'd'] },
      spec
    )
    expect(r.conflicts).toEqual([])
    expect(new Set(r.merged.suppliers as string[])).toEqual(new Set(['b', 'c', 'd']))
  })

  it('lists merge item by item, by id', () => {
    const r = mergeProposalEdits(
      base,
      {
        ...base,
        lines: [
          { id: '1', qty: 3 },
          { id: '2', qty: 5 },
        ],
      },
      {
        ...base,
        lines: [
          { id: '1', qty: 2 },
          { id: '2', qty: 5 },
          { id: '3', qty: 1 },
        ],
      },
      spec
    )
    expect(r.conflicts).toEqual([])
    expect(r.merged.lines).toEqual([
      { id: '1', qty: 3 },
      { id: '2', qty: 5 },
      { id: '3', qty: 1 },
    ])
  })

  it('merging x with an untouched side gives x', () => {
    const xs = [
      { ...base, replyBy: '2026-12-20' },
      { ...base, suppliers: ['z'] },
      { ...base, lines: [{ id: '9', qty: 1 }] },
    ]
    for (const x of xs) expect(mergeProposalEdits(base, x, base, spec).merged).toEqual(x)
  })
})
