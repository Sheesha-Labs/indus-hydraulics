import { describe, expect, it, vi } from 'vitest'
import type { ActionAi } from '../types'

/**
 * Action #9 (S12-T02): the model is asked only when more than a fifth of the lines have no trade; it can only put a
 * line in a trade that exists, with a quote found in that line; everything else stays Unsorted.
 */
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))

const trades = [
  { id: 't1', name: 'Bearings' },
  { id: 't2', name: 'Limit switches' },
]
const base = {
  enquiryId: 'e',
  ref: 'ENQ-2026-0001',
  trades,
  alreadyGrouped: false,
  seriesSeeded: true,
  sentSkipped: [],
  gmailFailed: false,
}
const line = (no: number, tradeId: string | null, description: string) => ({
  id: `l${no}`,
  no,
  tradeId,
  partNo: null,
  description,
  make: null,
})

function fakeAi(lines: Array<{ lineNo: number; trade: string | null; quote: string }>) {
  const call = vi.fn(async () => ({
    ok: true as const,
    value: { lines },
    usage: {} as never,
    costUsd: '0.0010',
    stopReason: 'end_turn',
    model: 'claude-sonnet-5-5',
    attempts: 1,
    callIds: ['c1'],
  }))
  return { ai: { call } as unknown as ActionAi, call }
}

describe('group_lines propose', () => {
  it('groups by part trade without a model call when few lines are unknown', async () => {
    const def = (await import('./group-lines')).default
    const { ai, call } = fakeAi([])
    const input = {
      ...base,
      lines: [
        line(1, 't1', 'Deep groove ball'),
        line(2, 't1', 'Taper roller'),
        line(3, 't2', 'Limit switch'),
        line(4, 't2', 'Roller lever'),
        line(5, null, 'Sundry item'),
      ],
    }
    const out = await def.propose(input, ai)
    expect(call).not.toHaveBeenCalled()
    expect(out.ok && out.out.groups.map((g) => [g.name, g.lineIds.length])).toEqual([
      ['Bearings', 2],
      ['Limit switches', 2],
      ['Unsorted', 1],
    ])
  })

  it('asks the model above a fifth; keeps only listed trades with a quote from the line', async () => {
    const def = (await import('./group-lines')).default
    const { ai, call } = fakeAi([
      { lineNo: 2, trade: 'Bearings', quote: 'spherical roller' },
      { lineNo: 3, trade: 'Gearboxes', quote: 'gear' },
      { lineNo: 4, trade: 'Limit switches', quote: 'not in the line' },
    ])
    const input = {
      ...base,
      lines: [
        line(1, 't1', 'Deep groove ball'),
        line(2, null, '22220 spherical roller'),
        line(3, null, 'Helical gear'),
        line(4, null, 'Roller lever'),
      ],
    }
    const out = await def.propose(input, ai)
    expect(call).toHaveBeenCalledTimes(1)
    if (!out.ok) throw new Error('expected ok')
    expect(out.out.suggested).toEqual([{ lineNo: 2, trade: 'Bearings', quote: 'spherical roller' }])
    expect(out.out.groups.map((g) => [g.name, g.lineIds])).toEqual([
      ['Bearings', ['l1', 'l2']],
      ['Unsorted', ['l3', 'l4']],
    ])
    const v = await def.verify(out.out, input)
    expect(v.confidence).toBe('likely')
    expect(def.toProposal(v, input).headline).toBe(
      'Group 4 lines into 1 trade group and reserve refs'
    )
  })

  it('verify refuses an enquiry that is already grouped and warns when the series is not set up', async () => {
    const def = (await import('./group-lines')).default
    const input = {
      ...base,
      alreadyGrouped: true,
      seriesSeeded: false,
      lines: [line(1, 't1', 'x')],
    }
    const v = await def.verify({ groups: [], suggested: [] }, input)
    expect(v.confidence).toBe('unsure')
    expect(v.checks.find((c) => c.label === 'IH-RFQ series set up')?.status).toBe('warn')
  })
})
