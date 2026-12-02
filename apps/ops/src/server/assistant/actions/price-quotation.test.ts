import { describe, expect, it, vi } from 'vitest'
import type { ActionAi } from '../types'
import type { PriceIn } from './price-quotation'

/**
 * #19 propose (S17-T02) with a mocked model: a valid answer is filled by code; a reason with its own digit or an
 * unknown placeholder gets one retry, then the code's reason; the model sees placeholder names only, never a price,
 * a margin or a supplier.
 */
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))

const input: PriceIn = {
  mode: 'price',
  quotationId: 'q',
  version: 3,
  enquiryRef: 'ENQ-2026-0001',
  number: null,
  currency: 'USD',
  floorPct: 12,
  lines: [
    {
      no: 1,
      enquiryLineId: 'l1',
      description: 'Gate valve',
      basis: 'client_category_band',
      flags: [],
      figures: {
        'margin:1': '18%',
        'rate:1': 'USD 5,800.00',
        'avg:1': '16%',
        'quotes:1': '9',
        'won:1': '6',
      },
      rate: '5800.0000',
      marginPct: '18.0000',
      belowFloor: false,
    },
    {
      no: 4,
      enquiryLineId: 'l4',
      description: 'Globe valve',
      basis: 'global_default',
      flags: ['below_floor'],
      figures: { 'margin:4': '9.8%', 'rate:4': 'USD 3,231.71' },
      rate: '3231.7100',
      marginPct: '9.8000',
      belowFloor: true,
    },
  ],
  qFigures: { floor: '12%', lines: '2', below: '1', qmargin: '17%' },
}

function fakeAi(answers: unknown[]) {
  let i = 0
  const call = vi.fn(async () => ({
    ok: true as const,
    value: answers[Math.min(i++, answers.length - 1)],
    usage: {} as never,
    costUsd: '0.0010',
    stopReason: 'end_turn',
    model: 'claude-sonnet-5-5',
    attempts: 1,
    callIds: [`c${i}`],
  }))
  return { ai: { call } as unknown as ActionAi, call }
}

describe('price_quotation propose', () => {
  it('fills a valid answer; the model sees names of figures only', async () => {
    const def = (await import('./price-quotation')).default
    const { ai, call } = fakeAi([
      {
        paragraph:
          'priced every line from your history; {{below}} line under the {{floor}} floor; margin {{qmargin}}',
        lines: [
          {
            lineNo: 1,
            reason: '{{avg:1}} average over {{quotes:1}} quotes for this client, won {{won:1}}',
          },
          { lineNo: 4, reason: 'below the {{floor}} floor: needs your decision' },
        ],
      },
    ])
    const r = await def.propose(input, ai)
    if (!r.ok || r.out.mode !== 'price') throw new Error('expected a price output')
    expect(r.out.paragraph).toBe(
      'priced every line from your history; 1 line under the 12% floor; margin 17%'
    )
    expect(r.out.reasons.map((x) => [x.no, x.text, x.source])).toEqual([
      [1, '16% average over 9 quotes for this client, won 6', 'model'],
      [4, 'below the 12% floor: needs your decision', 'model'],
    ])
    expect(r.out.belowFloor).toEqual([
      { no: 4, enquiryLineId: 'l4', marginPct: '9.8000', rate: '3231.7100' },
    ])
    const sent = JSON.stringify((call.mock.calls[0] as unknown[])[0])
    expect(sent).not.toMatch(/5,800|3,231|USD|Gate valve|Globe valve/)
  })

  it('a stray digit is retried once, then the code writes the reason', async () => {
    const def = (await import('./price-quotation')).default
    const bad = {
      paragraph: 'two lines priced',
      lines: [
        { lineNo: 1, reason: 'averaged 16% before' },
        { lineNo: 4, reason: '{{nope:4}} below' },
      ],
    }
    const { ai, call } = fakeAi([bad, bad])
    const r = await def.propose(input, ai)
    expect(call).toHaveBeenCalledTimes(2)
    const retry = JSON.stringify((call.mock.calls[1] as unknown[])[0])
    expect(retry).toContain('line 1: the reason writes a number itself')
    expect(retry).toContain('line 4: the reason uses an unknown placeholder {{nope:4}}')
    if (!r.ok || r.out.mode !== 'price') throw new Error('expected a price output')
    expect(r.out.reasons.map((x) => [x.text, x.source])).toEqual([
      ['16% average over 9 quotes for this client, won 6', 'code'],
      ['below the 12% floor: needs your decision', 'code'],
    ])
    expect(r.out.fallback).toBe(2)
  })

  it('the card for a line below the floor asks for the reason, once', async () => {
    const def = (await import('./price-quotation')).default
    const { ai } = fakeAi([{ paragraph: 'priced', lines: [] }])
    const r = await def.propose(input, ai)
    if (!r.ok) throw new Error('expected ok')
    const v = await def.verify(r.out, input)
    const card = def.toProposal(v, input)
    expect(card.headline).toBe('Quote line 4 at 9.8% (floor 12%)')
    expect(card.options?.at(-1)?.key).toBe('keep_floor')
    expect(v.checks.find((c) => c.status === 'warn')?.label).toBe('Below the 12% floor: line 4')
  })
})
