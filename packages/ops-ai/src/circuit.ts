/**
 * The AI provider's circuit breaker (S36-T01, board 220). Pure. Closed: calls go through. The first provider
 * failure (429, 529, 5xx or a dropped connection, after the SDK's own retries) opens it: Assistant runs park
 * instead of failing, and a probe tries again every few minutes. A probe that is due turns it half-open; a
 * success closes it, a failure opens it again. Budget refusals and model refusals are not provider failures and
 * never touch it.
 */
export type CircuitState = 'closed' | 'open' | 'half_open'

export interface Circuit {
  state: CircuitState
  openedAt: Date | null
  lastFailureAt: Date | null
  lastFailureCode: string | null
  consecutiveFailures: number
  nextProbeAt: Date | null
  lastSuccessAt: Date | null
}

export type CircuitEvent =
  { kind: 'failure'; code: string } | { kind: 'success' } | { kind: 'probe_due' }

export const CLOSED: Circuit = {
  state: 'closed',
  openedAt: null,
  lastFailureAt: null,
  lastFailureCode: null,
  consecutiveFailures: 0,
  nextProbeAt: null,
  lastSuccessAt: null,
}

const plus = (at: Date, minutes: number) => new Date(at.getTime() + minutes * 60_000)

export function nextCircuit(
  c: Circuit,
  e: CircuitEvent,
  now: Date,
  opts: { probeMinutes: number }
): Circuit {
  switch (e.kind) {
    case 'success':
      return { ...CLOSED, lastSuccessAt: now }
    case 'failure':
      return {
        ...c,
        state: 'open',
        openedAt: c.state === 'closed' ? now : (c.openedAt ?? now),
        lastFailureAt: now,
        lastFailureCode: e.code,
        consecutiveFailures: c.consecutiveFailures + 1,
        nextProbeAt: plus(now, opts.probeMinutes),
      }
    case 'probe_due':
      return c.state === 'open' &&
        c.nextProbeAt !== null &&
        now.getTime() >= c.nextProbeAt.getTime()
        ? { ...c, state: 'half_open' }
        : c
  }
}

/** True when a probe should be sent now. */
export function probeDue(c: Circuit, now: Date): boolean {
  return (
    c.state === 'half_open' ||
    (c.state === 'open' && c.nextProbeAt !== null && now >= c.nextProbeAt)
  )
}

/** Minutes before retry `attempt` (0-based): the schedule's step, the last one repeated. */
export function retryDelayFor(attempt: number, schedule: readonly number[] = [2, 4, 8]): number {
  return schedule[Math.min(Math.max(0, attempt), schedule.length - 1)] ?? 2
}
