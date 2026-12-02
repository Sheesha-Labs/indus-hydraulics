import { describe, expect, it, vi } from 'vitest'
import { buildCompareMatrix, rankCandidates, type CompareQuote } from '@indus/ops-core'
import type { ActionAi } from '../types'
import type { RecommendIn } from './recommend-sources'

/**
 * #18 propose (S16-T04) with a mocked model: a valid answer is used and filled by code; a pick outside the
 * candidates or a reason with its own digit gets one retry, then the code's reason; the model never receives a
 * supplier name or a figure, only keys and placeholder names.
 */
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))

const quote = (line: string, s: string, aed: string, wk: number): CompareQuote => ({
  quoteLineId: `${line}${s}`,
  quoteId: `Q${s}`,
  enquiryLineId: line,
  supplierId: s,
  landedUnitAed: aed,
  landedUnitQuote: null,
  supplierUnitPrice: aed,
  currency: 'AED',
  incoterm: 'EXW',
  incotermPlace: null,
  leadWeeks: wk,
  kind: 'exact',
})
const matrix = buildCompareMatrix({
  lines: [
    { id: 'l1', no: 1, description: 'Line 1', qty: '1' },
    { id: 'l2', no: 2, description: 'Line 2', qty: '1' },
  ],
  suppliers: [
    { id: 'A', name: 'Example Valve Co', currency: 'AED' },
    { id: 'B', name: 'Sample Fittings LLC', currency: 'AED' },
  ],
  quotes: [
    quote('l1', 'A', '100.00', 4),
    quote('l1', 'B', '106.00', 3),
    quote('l2', 'A', '50.00', 12),
    quote('l2', 'B', '55.00', 6),
  ],
  words: [],
  deadline: '2026-03-01',
  today: '2026-01-01',
})
const keyOf = new Map([
  ['A', 'S1'],
  ['B', 'S2'],
])
const input: RecommendIn = {
  enquiryId: 'e',
  ref: 'ENQ-2026-0001',
  deadline: '2026-03-01',
  lines: matrix.rows.map((r) => rankCandidates(r, keyOf, { deadlineLabel: '1 Mar' })!),
  names: { S1: 'Example Valve Co', S2: 'Sample Fittings LLC' },
  lessons: [],
}

function fakeAi(answers: unknown[]) {
  let i = 0
  const call = vi.fn(async () => ({
    ok: true as const,
    value: answers[Math.min(i++, answers.length - 1)],
    usage: {} as never,
    costUsd: '0.0100',
    stopReason: 'end_turn',
    model: 'claude-opus-5-5',
    attempts: 1,
    callIds: [`c${i}`],
  }))
  return { ai: { call } as unknown as ActionAi, call }
}

describe('recommend_sources propose', () => {
  it('uses a valid answer; figures and names are filled by code; the model sees keys only', async () => {
    const def = (await import('./recommend-sources')).default
    const { ai, call } = fakeAi([
      {
        lines: [
          {
            lineNo: 1,
            pick: 'S1',
            reason:
              'lowest landed, {{lead:1:S1}} meets {{deadline}} · {{S2}} {{dearer_pct:1:S2}} dearer',
            flags: [],
          },
          {
            lineNo: 2,
            pick: 'S2',
            reason: '{{S1}} cheaper but {{lead:2:S1}} misses {{deadline}}',
            flags: [],
          },
        ],
        summary: 'picked a source per line; one cheaper quote arrives late',
      },
    ])
    const r = await def.propose(input, ai)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.out.lines.map((l) => [l.pickKey, l.reason, l.source])).toEqual([
      ['S1', 'lowest landed, 4 wk meets 1 Mar · Sample Fittings LLC 6% dearer', 'model'],
      ['S2', 'Example Valve Co cheaper but 12 wk misses 1 Mar', 'model'],
    ])
    expect(r.out.fallbackLines).toBe(0)
    const sent = JSON.stringify((call.mock.calls[0] as unknown[])[0])
    expect(sent).not.toMatch(/Example Valve|Sample Fittings|100\.00|AED/)
  })

  it('a pick outside the candidates or a stray digit is retried once, then the code’s reason stands in', async () => {
    const def = (await import('./recommend-sources')).default
    const bad = {
      lines: [
        { lineNo: 1, pick: 'S9', reason: 'cheapest', flags: [] },
        { lineNo: 2, pick: 'S2', reason: '{{S2}} is 10% dearer but on time', flags: [] },
      ],
      summary: 'two lines',
    }
    const { ai, call } = fakeAi([bad, bad])
    const r = await def.propose(input, ai)
    expect(call).toHaveBeenCalledTimes(2)
    const retry = JSON.stringify((call.mock.calls[1] as unknown[])[0])
    expect(retry).toContain('line 1: the reason picks S9, which is not a candidate')
    expect(retry).toContain('line 2: the reason writes a number itself')
    if (!r.ok) throw new Error('expected ok')
    expect(r.out.lines.map((l) => [l.pickKey, l.source])).toEqual([
      ['S1', 'code'],
      ['S2', 'code'],
    ])
    expect(r.out.lines[1]!.reason).toBe('Example Valve Co cheaper but 12 wk misses 1 Mar')
    expect(r.out.fallbackLines).toBe(2)
    expect(r.out.summary).not.toMatch(/\d/)
  })

  it('one quote per line needs no model call', async () => {
    const def = (await import('./recommend-sources')).default
    const { ai, call } = fakeAi([])
    const one: RecommendIn = {
      ...input,
      lines: [{ ...input.lines[0]!, candidates: [input.lines[0]!.candidates[0]!] }],
    }
    const r = await def.propose(one, ai)
    expect(call).not.toHaveBeenCalled()
    expect(r.ok && r.out.lines[0]!.reason).toBe(
      'lowest landed, 4 wk meets 1 Mar · Sample Fittings LLC 6% dearer'
    )
  })
})
