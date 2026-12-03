import { beforeEach, describe, expect, it, vi } from 'vitest'

/** ops.brief.morning / evening (S30-T04): a holiday sends nothing; each person at their time, once. */
const h = vi.hoisted(() => ({
  working: true,
  people: [] as Array<{ userId: string; time: string }>,
  log: [] as string[],
}))
vi.mock('@indus/ops-db', () => ({ opsDb: {} }))
vi.mock('../../server/notify/brief-day', () => ({
  isBriefDay: async () => h.working,
  dubaiDate: () => '2026-12-09',
  todayAt: (t: string) => `2099-12-09T${t}:00.000+04:00`,
}))
vi.mock('../../server/notify/brief', () => ({
  briefRecipients: async () => h.people,
  sendBrief: async (id: string, kind: string) => {
    h.log.push(`send ${id} ${kind}`)
    return { status: 'sent' }
  },
}))

const { runBrief } = await import('./brief')
const step = {
  run: async (_id: string, fn: () => unknown) => fn(),
  sleepUntil: async (_n: string, at: string) => void h.log.push(`sleep ${at.slice(11, 16)}`),
} as never

beforeEach(() => {
  h.working = true
  h.people = []
  h.log = []
})

describe('ops.brief', () => {
  it('skips a day that is not a working day', async () => {
    h.people = [{ userId: 'u1', time: '07:30' }]
    h.working = false
    expect(await runBrief('morning', { step })).toEqual({ skipped: 'not a working day' })
    expect(h.log).toEqual([])
  })

  it('sends each person at their time, earliest first', async () => {
    h.people = [
      { userId: 'late', time: '08:15' },
      { userId: 'owner', time: '07:30' },
    ]
    const out = await runBrief('morning', { step })
    expect(h.log).toEqual(['sleep 07:30', 'send owner morning', 'sleep 08:15', 'send late morning'])
    expect(out).toEqual({ date: '2026-12-09', sent: { owner: 'sent', late: 'sent' } })
  })

  it('sends nobody the evening summary when nobody turned it on', async () => {
    expect(await runBrief('evening', { step })).toEqual({ date: '2026-12-09', sent: {} })
  })
})
