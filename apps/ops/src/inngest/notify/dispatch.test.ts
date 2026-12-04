import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * ops.notify.dispatch's timeline with a fake step (S30-T03): now-deliveries go at once; a quiet-hours hold sleeps
 * to the quiet end and delivers then; a notification resolved or read during the hold is skipped; nothing is sent
 * when the plan says none.
 */
const h = vi.hoisted(() => ({
  plan: null as null | { notificationId: string; push: string; email: string },
  wanted: true,
  log: [] as string[],
}))
vi.mock('@indus/ops-db', () => ({ opsDb: {} }))
vi.mock('../../server/notify/raise', () => ({ NOTIFICATION_CREATED: 'ops/notification.created' }))
vi.mock('../../server/notify/dispatch', () => ({
  planDispatch: async () => h.plan,
  holdOf: (p: { push: string; email: string }) =>
    [p.push, p.email].filter((d) => d !== 'now' && d !== 'none').sort()[0] ?? null,
  markHeld: async (_id: string, at: string) => void h.log.push(`held ${at.slice(11, 16)}`),
  stillWanted: async () => h.wanted,
  deliverPush: async () => {
    h.log.push('push')
    return { sent: 1 }
  },
  deliverEmail: async () => {
    h.log.push('email')
    return { status: 'sent' }
  },
}))

const { runNotifyDispatch } = await import('./dispatch')

const step = {
  run: async (_id: string, fn: () => unknown) => fn(),
  sleepUntil: async (_name: string, at: string) => void h.log.push(`sleep ${at.slice(11, 16)}`),
} as never
const event = {
  name: 'ops/notification.created',
  data: { notificationId: 'n1', userId: 'u1' },
} as never

beforeEach(() => {
  h.plan = null
  h.wanted = true
  h.log = []
})

describe('ops.notify.dispatch', () => {
  it('delivers now', async () => {
    h.plan = { notificationId: 'n1', push: 'now', email: 'now' }
    await runNotifyDispatch({ event, step })
    expect(h.log).toEqual(['push', 'email'])
  })

  it('holds through quiet hours, then delivers', async () => {
    const end = '2026-12-04T03:00:00.000Z'
    h.plan = { notificationId: 'n1', push: end, email: 'none' }
    await runNotifyDispatch({ event, step })
    expect(h.log).toEqual(['held 03:00', 'sleep 03:00', 'push'])
  })

  it('skips a notification resolved or read during the hold', async () => {
    h.plan = {
      notificationId: 'n1',
      push: '2026-12-04T03:00:00.000Z',
      email: '2026-12-04T03:00:00.000Z',
    }
    h.wanted = false
    expect(await runNotifyDispatch({ event, step })).toMatchObject({ held: 'skipped' })
    expect(h.log).toEqual(['held 03:00', 'sleep 03:00'])
  })

  it('sends nothing for brief only, or when already resolved', async () => {
    h.plan = { notificationId: 'n1', push: 'none', email: 'none' }
    await runNotifyDispatch({ event, step })
    h.plan = null
    expect(await runNotifyDispatch({ event, step })).toEqual({ skipped: 'resolved, read or gone' })
    expect(h.log).toEqual([])
  })
})
