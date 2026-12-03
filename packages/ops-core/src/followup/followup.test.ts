import { describe, expect, it } from 'vitest'
import { DEFAULT_COUNTRY_WEEKENDS } from '../calendar/weekends'
import {
  dueTouches,
  findValidityChase,
  planTouches,
  probabilityFor,
  resolveCadence,
  type CadenceRef,
} from './index'

const d = (s: string) => {
  const [year, month, day] = s.split('-').map(Number) as [number, number, number]
  return { year, month, day }
}
const calendar = {
  country: 'AE',
  holidays: [{ country: 'AE', date: '2026-12-02', kind: 'public_holiday' as const }],
  weekends: DEFAULT_COUNTRY_WEEKENDS,
}
const C: Record<string, CadenceRef> = {
  'New client': {
    name: 'New client',
    steps: {
      anchor: 'sent',
      touches: [
        { afterWorkingDays: 3, kind: 'reminder_to_user' },
        { afterWorkingDays: 8, kind: 'reminder_to_user' },
        { afterWorkingDays: 8, kind: 'email_to_client' },
        { afterWorkingDays: 15, kind: 'reminder_to_user' },
        { afterWorkingDays: 15, kind: 'email_to_client' },
      ],
      after: { everyWorkingDays: 15, maxMore: 4, thenTask: true },
    },
  },
  Active: {
    name: 'Active',
    steps: {
      anchor: 'sent',
      touches: [
        { afterWorkingDays: 5, kind: 'reminder_to_user' },
        { afterWorkingDays: 12, kind: 'reminder_to_user' },
        { afterWorkingDays: 12, kind: 'email_to_client' },
      ],
      after: { everyWorkingDays: 20, maxMore: null, thenTask: false },
    },
  },
  Tender: {
    name: 'Tender',
    steps: {
      anchor: 'award',
      touches: [
        { afterWorkingDays: 0, kind: 'reminder_to_user' },
        { afterWorkingDays: 5, kind: 'reminder_to_user' },
      ],
      after: null,
    },
  },
}
const cadences = Object.values(C)

describe('cadence resolution', () => {
  it('Tender for a tender, the client’s own, else New client or Active', () => {
    expect(
      resolveCadence({ isTender: true, clientCadence: C.Active!, wonOrders: 3, cadences })?.name
    ).toBe('Tender')
    expect(
      resolveCadence({ isTender: false, clientCadence: C.Tender!, wonOrders: 0, cadences })?.name
    ).toBe('Tender')
    expect(
      resolveCadence({ isTender: false, clientCadence: null, wonOrders: 0, cadences })?.name
    ).toBe('New client')
    expect(
      resolveCadence({ isTender: false, clientCadence: null, wonOrders: 2, cadences })?.name
    ).toBe('Active')
  })
})

describe('touch plan', () => {
  it('counts UAE working days (weekend and holidays skipped)', () => {
    // Sent Monday 30 Nov 2026; 2 Dec is a holiday; Sat–Sun weekend.
    const plan = planTouches({
      cadence: C.Active!,
      sentOn: d('2026-11-30'),
      ended: false,
      calendar,
    })
    expect(plan.slice(0, 3).map((t) => [t.step, t.due, t.kind])).toEqual([
      ['s0', '2026-12-08', 'reminder_to_user'],
      ['s1', '2026-12-17', 'reminder_to_user'],
      ['s2', '2026-12-17', 'email_to_client'],
    ])
    expect(plan[0]!.why).toBe('Active · 5 working days after sending')
    // Active repeats every 20 working days with no limit (six planned ahead) and no task.
    expect(plan.filter((t) => t.step.startsWith('a'))).toHaveLength(6)
    expect(plan.some((t) => t.kind === 'unresponsive_task')).toBe(false)
  })

  it('ends New client with four more reminders and an Unresponsive task', () => {
    const plan = planTouches({
      cadence: C['New client']!,
      sentOn: d('2026-11-30'),
      ended: false,
      calendar,
    })
    expect(plan.filter((t) => t.step.startsWith('a'))).toHaveLength(4)
    expect(plan.at(-1)).toMatchObject({ kind: 'unresponsive_task', step: 'u' })
  })

  it('restarts from a logged touch, honours a pause, and stops when ended', () => {
    const restarted = planTouches({
      cadence: C.Active!,
      sentOn: d('2026-11-30'),
      lastTouchOn: d('2026-12-10'),
      ended: false,
      calendar,
    })
    expect(restarted[0]).toMatchObject({ anchor: '2026-12-10', due: '2026-12-17' })
    expect(restarted[0]!.why).toContain('after the last follow-up')
    const paused = planTouches({
      cadence: C.Active!,
      sentOn: d('2026-11-30'),
      pausedUntil: d('2026-12-10'),
      ended: false,
      calendar,
    })
    expect(paused[0]!.due >= '2026-12-10').toBe(true)
    expect(
      planTouches({ cadence: C.Active!, sentOn: d('2026-11-30'), ended: true, calendar })
    ).toEqual([])
  })

  it('anchors a tender at its award date, and has none without one', () => {
    expect(
      planTouches({ cadence: C.Tender!, sentOn: d('2026-11-30'), ended: false, calendar })
    ).toEqual([])
    const plan = planTouches({
      cadence: C.Tender!,
      sentOn: d('2026-11-30'),
      awardOn: d('2027-01-11'),
      ended: false,
      calendar,
    })
    expect(plan.map((t) => t.due)).toEqual(['2027-01-11', '2027-01-18'])
  })

  it('takes what is due today', () => {
    const plan = planTouches({
      cadence: C.Active!,
      sentOn: d('2026-11-30'),
      ended: false,
      calendar,
    })
    expect(dueTouches(plan, '2026-12-08').map((t) => t.step)).toEqual(['s0'])
    expect(dueTouches(plan, '2026-12-07')).toEqual([])
  })
})

describe('never chase validity', () => {
  it('finds validity, expiry and pressure in our words', () => {
    for (const t of [
      'Our quotation is valid until 30 December.',
      'Please note the validity of 30 days.',
      'The offer expires next week.',
      'Prices may change after this month.',
      'Before the offer ends, please confirm.',
      'This is a limited-time price.',
      'The quotation will no longer be valid after Friday.',
      'We cannot hold the price for long.',
    ])
      expect(findValidityChase(t).length, t).toBeGreaterThan(0)
  })
  it('leaves a neutral follow-up and the client’s quoted words alone', () => {
    expect(
      findValidityChase(
        'Dear Omar,\n\nIs there anything you need from us to decide on INDUS/Q27001?\n\nKind regards'
      )
    ).toEqual([])
    expect(
      findValidityChase('Happy to help.\n\n> Is your quotation still valid until Friday?')
    ).toEqual([])
    expect(
      findValidityChase('Thanks.\nOn 3 Dec 2026, Omar wrote:\nHow long is the validity?')
    ).toEqual([])
  })
})

describe('probability', () => {
  const table = { received: 20, budget_approval: 50, po_to_follow: 85 }
  it('takes the table, unless typed', () => {
    expect(probabilityFor('budget_approval', table)).toBe(50)
    expect(probabilityFor('budget_approval', table, 65)).toBe(65)
    expect(probabilityFor('budget_approval', table, 140)).toBe(100)
    expect(probabilityFor('unknown', table)).toBeNull()
    expect(probabilityFor(null, table)).toBeNull()
  })
})

describe('counter-offer margin', () => {
  it('is (target − landed) / target in the quotation currency', async () => {
    const { counterOfferMarginPct } = await import('./probability')
    // Landed AED 367,250 = USD 100,000 at 3.6725; a target of USD 120,000 leaves 16.7%.
    expect(counterOfferMarginPct(120_000, 367_250, 3.6725)).toBe(16.7)
    expect(counterOfferMarginPct(90_000, 367_250, 3.6725)).toBe(-11.1)
    expect(counterOfferMarginPct(0, 367_250, 3.6725)).toBeNull()
    expect(counterOfferMarginPct(1000, null, 3.6725)).toBeNull()
  })
})
