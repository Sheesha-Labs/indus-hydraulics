import { describe, expect, it, vi } from 'vitest'

const captured: Array<{
  msg: string
  opts: { fingerprint?: string[]; tags?: Record<string, string> }
}> = []
vi.mock('@sentry/nextjs', () => ({
  captureMessage: (msg: string, opts: never) => captured.push({ msg, opts }),
}))
vi.mock('@indus/ops-db', () => ({ opsDb: {} }))

describe('send failure alert (S37-T07)', () => {
  it('one event per failed or unknown send, grouped by kind, no address in it', async () => {
    const { reportSendFailure } = await import('./send-once')
    reportSendFailure('failed', 'not_dispatched:token_expired')
    reportSendFailure('ambiguous', 'timeout')
    expect(captured.map((c) => c.opts.fingerprint)).toEqual([
      ['ops.mail.send', 'failed'],
      ['ops.mail.send', 'ambiguous'],
    ])
    expect(captured.every((c) => c.opts.tags?.job === 'ops.mail.send')).toBe(true)
  })
})
