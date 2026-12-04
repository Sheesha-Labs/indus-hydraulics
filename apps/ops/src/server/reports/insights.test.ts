import { describe, expect, it, vi } from 'vitest'
import type { Fact } from '@indus/ops-core'

/**
 * Report insights (S33-T03) with the model mocked: verified insights survive, a failing one is dropped and logged,
 * a paused Assistant makes no call, a stored note for the same facts is shown without asking again, and a stale one
 * asks the job (deduplicated) and shows the facts meanwhile.
 */
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
const sent: unknown[] = []
vi.mock('../../inngest/emit', () => ({
  emitEvent: async (e: unknown) => {
    sent.push(e)
    return true
  },
}))
vi.mock('../assistant/ai-ledger', () => ({ aiLedger: {} }))
vi.mock('../assistant/model', () => ({ assistantTransport: () => ({}) }))
vi.mock('../assistant/state', () => ({ isAssistantPaused: async () => false }))

const { generateInsights, dataHashOf } = await import('./insights')
const { noteFor } = await import('../../data/reports/notes')

const FACTS: Fact[] = [
  {
    id: 'loss.price.count',
    text: '14 losses were on price',
    values: [{ key: 'count', value: 14, display: '14' }],
    weight: 5,
  },
  {
    id: 'winrate.count',
    text: 'The win rate by count is 33%',
    values: [{ key: 'pct', value: 33, display: '33%' }],
    weight: 3,
  },
]
const scope = {
  report: 'winloss' as const,
  periodKey: '12m',
  scopeKey: 'owner:margins',
  facts: FACTS,
  deniedNames: [],
}

const modelSays = (insights: Array<{ text: string; factIds: string[] }>) =>
  vi.fn(async () => ({
    ok: true as const,
    value: { insights },
    costUsd: '0.001000',
    callIds: ['call-1'],
    model: 'm',
    usage: {} as never,
    stopReason: 'end_turn',
    attempts: 1,
  }))

describe('report insights', () => {
  it('keeps verified insights and drops the rest with a reason', async () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined)
    const call = modelSays([
      { text: '14 losses were on price.', factIds: ['loss.price.count'] },
      { text: 'We win 40% of the time.', factIds: ['winrate.count'] },
      { text: 'Hoses win where we hold stock.', factIds: ['winrate.count'] },
    ])
    const out = await generateInsights(scope, { call: call as never, paused: async () => false })
    expect(out.status).toBe('stored')
    expect(out.insights).toEqual([
      { text: '14 losses were on price.', factIds: ['loss.price.count'] },
    ])
    expect(out.dropped.map((d) => d.reason)).toEqual([
      'number 40% is not in a cited fact',
      'mentions stock',
    ])
    expect(out.aiCallId).toBe('call-1')
    expect(warn).toHaveBeenCalledTimes(2)
    const arg = (call.mock.calls[0] as unknown[])[0] as {
      purpose: string
      effort: string
      user: string
    }
    expect(arg.purpose).toBe('summarise')
    expect(arg.effort).toBe('low')
    expect(arg.user).toContain('"id":"loss.price.count"')
  })

  it('makes no call while the Assistant is paused', async () => {
    const call = modelSays([])
    const out = await generateInsights(scope, { call: call as never, paused: async () => true })
    expect(out.status).toBe('paused')
    expect(call).not.toHaveBeenCalled()
  })

  it('shows a stored note written from the same facts without asking again', async () => {
    sent.length = 0
    const n = await noteFor({
      report: 'winloss',
      periodKey: '12m',
      scopeKey: 'owner:margins',
      facts: FACTS,
      stored: {
        id: '0190f3a2-7b1c-7000-8000-0000000000cc',
        dataHash: dataHashOf(FACTS),
        insights: [{ text: 'x', factIds: ['loss.price.count'] }],
      },
    })
    expect(n).toEqual({
      status: 'ready',
      items: [
        {
          text: 'x',
          factIds: ['loss.price.count'],
          evidenceId: 'ri_0190f3a2-7b1c-7000-8000-0000000000cc~i1',
        },
      ],
    })
    expect(sent).toHaveLength(0)
  })

  it('asks the job for a stale note and shows the two strongest facts meanwhile', async () => {
    sent.length = 0
    const n = await noteFor({
      report: 'winloss',
      periodKey: '12m',
      scopeKey: 'owner:margins',
      facts: FACTS,
      stored: { id: 'x', dataHash: 'old', insights: [] },
    })
    expect(n).toEqual({
      status: 'preparing',
      fallback: ['14 losses were on price.', 'The win rate by count is 33%.'],
    })
    expect(sent).toEqual([
      expect.objectContaining({
        name: 'ops/report.insights.requested',
        id: expect.stringMatching(
          new RegExp(
            `^reports:winloss:12m:owner:margins:${dataHashOf(FACTS)}:\\d{4}-\\d{2}-\\d{2}$`
          )
        ),
        data: { report: 'winloss', periodKey: '12m', scopeKey: 'owner:margins' },
      }),
    ])
  })
})
