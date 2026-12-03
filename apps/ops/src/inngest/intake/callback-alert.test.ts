import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * ops.callback.alert's timeline with a fake clock and a fake step (S19-T04): a call-back received Mon 10:00 with
 * the promise at 11:00 is reminded at 10:45 ("due in 15 min") and called overdue at 11:00; logging a call in
 * between leaves the overdue step with nothing to say (and, in Inngest, cancelOn ends the run first).
 */
const h = vi.hoisted(() => ({
  open: true,
  log: [] as string[],
  now: 0,
}))
vi.mock('@indus/ops-db', () => ({ opsDb: {} }))
vi.mock('../../server/intake/callbacks', () => ({
  CALLBACK_CALLED: 'ops/callback.called',
  alertPlan: async () => ({
    alertAt: '2026-11-30T06:45:00.000Z',
    dueAt: '2026-11-30T07:00:00.000Z',
    open: h.open,
  }),
  announceCallback: async () => {
    h.log.push('announce')
    return { raised: h.open }
  },
  remindCallback: async (_id: string, stage: string) => {
    h.log.push(
      `${new Date(h.now).toISOString().slice(11, 16)}Z ${stage}${h.open ? '' : ' (closed: nothing)'}`
    )
    return { raised: h.open }
  },
}))
vi.mock('../../server/intake/follow-up', () => ({ CALLBACK_CREATED: 'ops/callback.created' }))

const { runCallbackAlert } = await import('./callback-alert')

const realNow = Date.now
function clock(): number {
  return h.now
}

function fakeStep(onSleep?: (name: string) => void) {
  return {
    run: async (_id: string, fn: () => unknown) => fn(),
    sleepUntil: async (name: string, at: string) => {
      h.log.push(`sleep ${name} → ${at.slice(11, 16)}Z`)
      h.now = new Date(at).getTime()
      onSleep?.(name)
    },
  } as never
}

beforeEach(() => {
  h.now = new Date('2026-11-30T06:00:00.000Z').getTime() // Mon 10:00 Gulf time
  Date.now = clock
  h.open = true
  h.log = []
})
afterEach(() => {
  Date.now = realNow
})

describe('ops.callback.alert', () => {
  it('announces the call-back, reminds 15 minutes before the promise and says overdue at it', async () => {
    const out = await runCallbackAlert({
      event: { name: 'ops/callback.created', data: { id: 'cb1' } },
      step: fakeStep(),
    })
    expect(h.log).toEqual([
      'announce',
      'sleep reminder → 06:45Z',
      '06:45Z soon',
      'sleep promise → 07:00Z',
      '07:00Z overdue',
    ])
    expect(out).toEqual({ soon: true, overdue: true })
  })

  it('a call logged after the reminder: the overdue step finds it closed', async () => {
    const out = await runCallbackAlert({
      event: { name: 'ops/callback.created', data: { id: 'cb1' } },
      step: fakeStep((name) => {
        if (name === 'promise') h.open = false
      }),
    })
    expect(h.log.at(-1)).toBe('07:00Z overdue (closed: nothing)')
    expect(out).toEqual({ soon: true, overdue: false })
  })

  it('a call-back no longer open when the run starts does nothing', async () => {
    h.open = false
    expect(
      await runCallbackAlert({
        event: { name: 'ops/callback.created', data: { id: 'cb1' } },
        step: fakeStep(),
      })
    ).toEqual({ skipped: 'not open' })
    expect(h.log).toEqual([])
  })
})
