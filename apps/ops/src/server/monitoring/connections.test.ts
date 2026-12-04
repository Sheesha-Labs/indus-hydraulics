import { describe, expect, it, vi } from 'vitest'

const captured: Array<{
  msg: string
  opts: { fingerprint?: string[]; tags?: Record<string, string> }
}> = []
vi.mock('@sentry/nextjs', () => ({
  captureMessage: (msg: string, opts: never) => captured.push({ msg, opts }),
}))
vi.mock('@indus/ops-db', () => ({ opsDb: {} }))

describe('ops_app connection alert (S37-T07)', () => {
  it('fires above 12 with one stable fingerprint, not at 12', async () => {
    const { reportConnections, CONNECTION_FINGERPRINT } = await import('./connections')
    expect(reportConnections(12, 'heartbeat')).toBe(false)
    expect(captured).toEqual([])
    expect(reportConnections(13, 'heartbeat')).toBe(true)
    expect(reportConnections(14, 'health')).toBe(true)
    expect(captured).toHaveLength(2)
    for (const c of captured) expect(c.opts.fingerprint).toEqual([...CONNECTION_FINGERPRINT])
    expect(captured.map((c) => c.opts.tags?.job)).toEqual(['heartbeat', 'health'])
  })
})
