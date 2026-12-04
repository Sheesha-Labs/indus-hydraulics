import { ProviderUnavailableError } from '@indus/ops-ai'
import { RetryAfterError } from 'inngest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** S36-T01: a provider outage in the model step retries at +2, +4, +8 minutes and opens the circuit. */
const h = vi.hoisted(() => ({ state: 'closed' as string, failures: [] as string[], successes: 0 }))
vi.mock('server-only', () => ({}))
vi.mock('../integrations/provider-circuit', () => ({
  getCircuit: async () => ({ state: h.state }),
  recordProviderFailure: async (_p: string, code: string) => void h.failures.push(code),
  recordProviderSuccess: async () => void (h.successes += 1),
}))
vi.mock('../settings/get', () => ({ getSetting: async () => ({ aiRetryMinutes: [2, 4, 8] }) }))

const { guardModelStep, isProviderDown } = await import('./provider-guard')

describe('the model step during an AI outage', () => {
  beforeEach(() => {
    h.state = 'closed'
    h.failures = []
    h.successes = 0
  })

  it('retries at +2, +4 and +8 minutes, recording each failure', async () => {
    const delays: string[] = []
    for (const attempt of [0, 1, 2]) {
      const e = await guardModelStep(attempt, async () => {
        throw new ProviderUnavailableError('overloaded', 529)
      }).catch((x: unknown) => x)
      expect(e).toBeInstanceOf(RetryAfterError)
      expect(isProviderDown(e)).toBe(true)
      delays.push(String((e as RetryAfterError).retryAfter))
    }
    // Inngest keeps the delay in seconds: 2, 4 and 8 minutes.
    expect(delays).toEqual(['120', '240', '480'])
    expect(h.failures).toEqual(['529', '529', '529'])
  })

  it('other errors pass through untouched; a success while open closes the circuit', async () => {
    await expect(
      guardModelStep(0, async () => {
        throw new Error('bug')
      })
    ).rejects.toThrow('bug')
    expect(h.failures).toEqual([])
    h.state = 'open'
    await expect(guardModelStep(0, async () => 42)).resolves.toBe(42)
    expect(h.successes).toBe(1)
  })
})
