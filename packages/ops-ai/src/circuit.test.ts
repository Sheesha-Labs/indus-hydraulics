import { describe, expect, it } from 'vitest'
import {
  CLOSED,
  nextCircuit,
  probeDue,
  retryDelayFor,
  type Circuit,
  type CircuitEvent,
} from './circuit'

const T0 = new Date('2026-12-04T08:00:00Z')
const at = (m: number) => new Date(T0.getTime() + m * 60_000)
const opts = { probeMinutes: 2 }

describe('provider circuit (S36-T01)', () => {
  it('opens on the first failure, half-opens when the probe is due, closes on success', () => {
    const open = nextCircuit(CLOSED, { kind: 'failure', code: '529' }, T0, opts)
    expect(open).toMatchObject({
      state: 'open',
      openedAt: T0,
      consecutiveFailures: 1,
      nextProbeAt: at(2),
    })
    expect(probeDue(open, at(1))).toBe(false)
    expect(nextCircuit(open, { kind: 'probe_due' }, at(1), opts).state).toBe('open')
    const half = nextCircuit(open, { kind: 'probe_due' }, at(2), opts)
    expect(half.state).toBe('half_open')
    expect(probeDue(half, at(2))).toBe(true)
    const again = nextCircuit(half, { kind: 'failure', code: '529' }, at(2), opts)
    expect(again).toMatchObject({
      state: 'open',
      openedAt: T0,
      consecutiveFailures: 2,
      nextProbeAt: at(4),
    })
    const closed = nextCircuit(again, { kind: 'success' }, at(4), opts)
    expect(closed).toEqual({ ...CLOSED, lastSuccessAt: at(4) })
  })

  it('never closes without a success (any sequence of failures and probes)', () => {
    const events: CircuitEvent[] = [{ kind: 'failure', code: '429' }, { kind: 'probe_due' }]
    for (let seed = 0; seed < 200; seed++) {
      let c: Circuit = nextCircuit(CLOSED, { kind: 'failure', code: '500' }, T0, opts)
      let x = seed
      for (let i = 0; i < 20; i++) {
        x = (x * 1103515245 + 12345) % 2 ** 31
        c = nextCircuit(c, events[x % 2]!, at(i + 1), opts)
        expect(c.state).not.toBe('closed')
      }
    }
  })

  it('a probe is not due on a closed circuit', () => {
    expect(probeDue(CLOSED, T0)).toBe(false)
    expect(nextCircuit(CLOSED, { kind: 'probe_due' }, T0, opts)).toBe(CLOSED)
  })

  it('retries at 2, 4 and 8 minutes', () => {
    expect([0, 1, 2, 3].map((a) => retryDelayFor(a))).toEqual([2, 4, 8, 8])
    expect(retryDelayFor(1, [1, 3])).toBe(3)
  })
})
