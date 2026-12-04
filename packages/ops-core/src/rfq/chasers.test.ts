import { describe, expect, it } from 'vitest'
import { DEFAULT_COUNTRY_WEEKENDS } from '../calendar/weekends'
import type { HolidayRow } from '../calendar/working-day'
import { instantAt } from '../calendar/zoned'
import type { SendTimingRules } from '../sending/next-send-slot'
import {
  chaseBaseDate,
  chaserSlot,
  localTimeLabel,
  movedReplyByForOoo,
  planNextChase,
  replyByPassed,
  type ChaseRecipient,
  type ChaserRules,
} from './chasers'

const RULES: ChaserRules = {
  firstAfterWorkingDays: 1,
  everyWorkingDays: 2,
  max: 3,
  skipOutOfOffice: true,
  noFridayAfter: '15:00',
}
const TIMING: SendTimingRules = {
  clientHours: { start: '08:00', end: '18:00' },
  window: { after: '18:00', releaseAt: '08:30' },
  ramadanHours: { start: '10:00', end: '15:00' },
  supplierMorning: { start: '09:00', end: '11:00' },
  chaserNoFridayAfter: '15:00',
}
const W = DEFAULT_COUNTRY_WEEKENDS
const NONE: HolidayRow[] = []

function at(day: string, hhmm: string, tz: string): Date {
  const [y, m, d] = day.split('-').map(Number)
  const [h, mi] = hhmm.split(':').map(Number)
  return instantAt({ year: y!, month: m!, day: d! }, h!, mi!, tz)
}

function rec(over: Partial<ChaseRecipient> = {}): ChaseRecipient {
  return {
    status: 'sent',
    replyBy: '2026-12-03', // Thursday
    promisedBy: null,
    chasersSent: 0,
    lastChasedAt: null,
    outOfOfficeUntil: null,
    escalated: false,
    country: 'AE',
    tz: 'Asia/Dubai',
    ...over,
  }
}

const plan = (r: ChaseRecipient, now: Date, holidays = NONE, rules = RULES) =>
  planNextChase({ recipient: r, rules, now, holidays, weekends: W })

describe('planNextChase · the board 99 rule', () => {
  const table: Array<[string, ChaseRecipient, Date, ReturnType<typeof plan>]> = [
    [
      'reply-by Thursday (UAE) → chaser 1 due Friday',
      rec(),
      at('2026-12-04', '08:00', 'Asia/Dubai'),
      { kind: 'chase', n: 1, dueDate: '2026-12-04' },
    ],
    [
      'on the reply-by day itself nothing is due',
      rec(),
      at('2026-12-03', '16:00', 'Asia/Dubai'),
      { kind: 'wait', until: '2026-12-04', reason: 'not_due' },
    ],
    [
      'reply-by Friday (UAE) → chaser 1 Monday (the weekend is not a working day)',
      rec({ replyBy: '2026-12-04' }),
      at('2026-12-05', '10:00', 'Asia/Dubai'),
      { kind: 'wait', until: '2026-12-07', reason: 'not_due' },
    ],
    [
      'Saudi supplier: reply-by Wednesday → Thursday (Friday and Saturday are the weekend)',
      rec({ replyBy: '2026-12-02', country: 'SA', tz: 'Asia/Riyadh' }),
      at('2026-12-03', '09:30', 'Asia/Riyadh'),
      { kind: 'chase', n: 1, dueDate: '2026-12-03' },
    ],
    [
      'Saudi supplier: reply-by Thursday → Sunday',
      rec({ replyBy: '2026-12-03', country: 'SA', tz: 'Asia/Riyadh' }),
      at('2026-12-04', '09:30', 'Asia/Riyadh'),
      { kind: 'wait', until: '2026-12-06', reason: 'not_due' },
    ],
    [
      'a public holiday is skipped',
      rec(),
      at('2026-12-04', '09:00', 'Asia/Dubai'),
      { kind: 'wait', until: '2026-12-07', reason: 'not_due' },
    ],
    [
      'chaser 2 is two working days after chaser 1 left',
      rec({
        chasersSent: 1,
        lastChasedAt: at('2026-12-04', '09:00', 'Asia/Dubai'),
        status: 'no_reply',
      }),
      at('2026-12-08', '09:00', 'Asia/Dubai'),
      { kind: 'chase', n: 2, dueDate: '2026-12-08' },
    ],
    [
      'chaser 2 is not due the next working day',
      rec({
        chasersSent: 1,
        lastChasedAt: at('2026-12-04', '09:00', 'Asia/Dubai'),
        status: 'no_reply',
      }),
      at('2026-12-07', '09:00', 'Asia/Dubai'),
      { kind: 'wait', until: '2026-12-08', reason: 'not_due' },
    ],
    [
      'chaser 3 after chaser 2',
      rec({
        chasersSent: 2,
        lastChasedAt: at('2026-12-08', '09:00', 'Asia/Dubai'),
        status: 'no_reply',
      }),
      at('2026-12-10', '10:00', 'Asia/Dubai'),
      { kind: 'chase', n: 3, dueDate: '2026-12-10' },
    ],
    [
      'three sent with no reply → escalate',
      rec({
        chasersSent: 3,
        lastChasedAt: at('2026-12-10', '09:00', 'Asia/Dubai'),
        status: 'no_reply',
      }),
      at('2026-12-10', '12:00', 'Asia/Dubai'),
      { kind: 'escalate' },
    ],
    [
      'already escalated → nothing more',
      rec({ chasersSent: 3, escalated: true, status: 'no_reply' }),
      at('2026-12-15', '12:00', 'Asia/Dubai'),
      { kind: 'none', why: 'escalated' },
    ],
    [
      'out of office until Monday → wait until Tuesday',
      rec({ outOfOfficeUntil: '2026-12-07', status: 'auto_reply' }),
      at('2026-12-04', '09:00', 'Asia/Dubai'),
      { kind: 'wait', until: '2026-12-08', reason: 'ooo' },
    ],
    [
      'back from leave → chaser 1 on the first working day back',
      rec({ outOfOfficeUntil: '2026-12-07', status: 'auto_reply' }),
      at('2026-12-08', '09:30', 'Asia/Dubai'),
      { kind: 'chase', n: 1, dueDate: '2026-12-08' },
    ],
    [
      'a partial quote counts from the promised date',
      rec({ status: 'partial_quote', promisedBy: '2026-12-09' }),
      at('2026-12-08', '09:00', 'Asia/Dubai'),
      { kind: 'wait', until: '2026-12-10', reason: 'not_due' },
    ],
    [
      'a partial quote without a promise counts from reply-by',
      rec({ status: 'partial_quote' }),
      at('2026-12-04', '09:00', 'Asia/Dubai'),
      { kind: 'chase', n: 1, dueDate: '2026-12-04' },
    ],
    [
      'an open question pauses the chase',
      rec({ status: 'replied_question' }),
      at('2026-12-10', '09:00', 'Asia/Dubai'),
      { kind: 'wait', until: null, reason: 'paused' },
    ],
    [
      'quoted is done',
      rec({ status: 'quoted' }),
      at('2026-12-10', '09:00', 'Asia/Dubai'),
      { kind: 'none', why: 'not_chaseable' },
    ],
    [
      'withdrawn is done',
      rec({ status: 'withdrawn' }),
      at('2026-12-10', '09:00', 'Asia/Dubai'),
      { kind: 'none', why: 'not_chaseable' },
    ],
    [
      'not sent yet',
      rec({ status: 'scheduled' }),
      at('2026-12-10', '09:00', 'Asia/Dubai'),
      { kind: 'none', why: 'not_chaseable' },
    ],
    [
      'no reply-by on record',
      rec({ replyBy: null }),
      at('2026-12-10', '09:00', 'Asia/Dubai'),
      { kind: 'none', why: 'no_reply_by' },
    ],
  ]
  it.each(table)('%s', (name, r, now, want) => {
    const holidays: HolidayRow[] =
      name === 'a public holiday is skipped'
        ? [{ country: 'AE', date: '2026-12-04', kind: 'public_holiday' }]
        : []
    expect(plan(r, now, holidays)).toEqual(want)
  })

  it('max 1 escalates after one chaser; a stored max above 3 is held at 3', () => {
    const one = rec({ chasersSent: 1, lastChasedAt: at('2026-12-04', '09:00', 'Asia/Dubai') })
    expect(plan(one, at('2026-12-08', '09:00', 'Asia/Dubai'), NONE, { ...RULES, max: 1 })).toEqual({
      kind: 'escalate',
    })
    const three = rec({ chasersSent: 3, lastChasedAt: at('2026-12-10', '09:00', 'Asia/Dubai') })
    expect(
      plan(three, at('2026-12-14', '09:00', 'Asia/Dubai'), NONE, { ...RULES, max: 9 })
    ).toEqual({
      kind: 'escalate',
    })
  })

  it('ignores out of office when the rule says so', () => {
    const r = rec({ outOfOfficeUntil: '2026-12-07', status: 'auto_reply' })
    expect(
      plan(r, at('2026-12-04', '09:00', 'Asia/Dubai'), NONE, { ...RULES, skipOutOfOffice: false })
    ).toEqual({ kind: 'chase', n: 1, dueDate: '2026-12-04' })
  })
})

describe('chaserSlot · never Friday after 15:00 or the weekend, supplier-local', () => {
  const slot = (
    dueDate: string,
    now: Date,
    country: string,
    tz: string,
    ooo: string | null = null
  ) =>
    chaserSlot({
      dueDate,
      now,
      recipient: { country, tz, outOfOfficeUntil: ooo },
      rules: RULES,
      timing: TIMING,
      holidays: NONE,
      weekends: W,
    })

  it('due Friday, run at 09:00 Dubai → Friday 09:00 in Dubai (the supplier morning)', () => {
    const s = slot('2026-12-04', at('2026-12-04', '09:00', 'Asia/Dubai'), 'AE', 'Asia/Dubai')
    expect(s.at.toISOString()).toBe(at('2026-12-04', '09:00', 'Asia/Dubai').toISOString())
    expect(s.reason).toBe('now')
  })

  it('Friday 16:00 local → Monday 09:00 local', () => {
    const s = slot('2026-12-04', at('2026-12-04', '16:00', 'Asia/Dubai'), 'AE', 'Asia/Dubai')
    expect(s.at.toISOString()).toBe(at('2026-12-07', '09:00', 'Asia/Dubai').toISOString())
    expect(s.reason).toBe('chaser_friday')
  })

  it('due on a future date → that day at 09:00 supplier time', () => {
    const s = slot('2026-12-08', at('2026-12-04', '09:00', 'Asia/Dubai'), 'JP', 'Asia/Tokyo')
    expect(s.at.toISOString()).toBe(at('2026-12-08', '09:00', 'Asia/Tokyo').toISOString())
  })

  it('a Saudi supplier is never chased on Friday or Saturday', () => {
    const s = slot('2026-12-04', at('2026-12-04', '07:00', 'Asia/Riyadh'), 'SA', 'Asia/Riyadh')
    expect(s.at.toISOString()).toBe(at('2026-12-06', '09:00', 'Asia/Riyadh').toISOString())
  })

  it('a UAE supplier is never chased at the weekend', () => {
    const s = slot('2026-12-05', at('2026-12-05', '10:00', 'Asia/Dubai'), 'AE', 'Asia/Dubai')
    expect(s.at.toISOString()).toBe(at('2026-12-07', '09:00', 'Asia/Dubai').toISOString())
  })

  it('after the morning window → the next working morning', () => {
    const s = slot('2026-12-07', at('2026-12-07', '12:00', 'Asia/Tokyo'), 'JP', 'Asia/Tokyo')
    expect(s.at.toISOString()).toBe(at('2026-12-08', '09:00', 'Asia/Tokyo').toISOString())
  })

  it('out of office → the first working morning after the return', () => {
    const s = slot(
      '2026-12-04',
      at('2026-12-04', '09:00', 'Asia/Dubai'),
      'AE',
      'Asia/Dubai',
      '2026-12-07'
    )
    expect(s.at.toISOString()).toBe(at('2026-12-08', '09:00', 'Asia/Dubai').toISOString())
    expect(s.reason).toBe('out_of_office')
  })
})

describe('reply-by helpers', () => {
  it('moves reply-by past an absence, never earlier', () => {
    expect(movedReplyByForOoo('2026-11-27', '2026-11-27', 'AE', NONE, W)).toBe('2026-11-30')
    expect(movedReplyByForOoo('2026-12-10', '2026-12-01', 'AE', NONE, W)).toBe('2026-12-10')
    expect(movedReplyByForOoo('2026-11-26', '2026-11-26', 'JP', NONE, W)).toBe('2026-11-27')
  })

  it('reply-by passes at the supplier’s local midnight', () => {
    expect(replyByPassed('2026-12-03', at('2026-12-03', '23:00', 'Asia/Tokyo'), 'Asia/Tokyo')).toBe(
      false
    )
    expect(replyByPassed('2026-12-03', at('2026-12-04', '00:30', 'Asia/Tokyo'), 'Asia/Tokyo')).toBe(
      true
    )
    expect(replyByPassed(null, new Date(), 'Asia/Dubai')).toBe(false)
  })

  it('base date by status', () => {
    expect(chaseBaseDate(rec())).toBe('2026-12-03')
    expect(chaseBaseDate(rec({ status: 'partial_quote', promisedBy: '2026-12-09' }))).toBe(
      '2026-12-09'
    )
    expect(chaseBaseDate(rec({ status: 'replied_question' }))).toBeNull()
    expect(chaseBaseDate(rec({ status: 'draft' }))).toBeNull()
  })

  it('labels the next chaser in the supplier’s zone with the Dubai time', () => {
    const t = at('2026-12-07', '09:00', 'Asia/Tokyo')
    expect(localTimeLabel(t, 'Asia/Tokyo')).toBe('Mon 09:00 Tokyo = 04:00 Dubai')
    expect(localTimeLabel(at('2026-12-07', '09:00', 'Asia/Dubai'), 'Asia/Dubai')).toBe(
      'Mon 09:00 Dubai'
    )
    expect(localTimeLabel(at('2026-12-07', '09:00', 'America/Chicago'), 'America/Chicago')).toBe(
      'Mon 09:00 Chicago = 19:00 Dubai'
    )
    expect(localTimeLabel(at('2026-12-07', '16:00', 'America/Chicago'), 'America/Chicago')).toBe(
      'Mon 16:00 Chicago = Tue 02:00 Dubai'
    )
  })
})

describe('tender chasers (S32-T07)', () => {
  const W = { default: [0, 6], byCountry: { AE: [0, 6] } }
  const r = {
    status: 'sent' as const,
    replyBy: '2025-11-14',
    promisedBy: null,
    chasersSent: 0,
    lastChasedAt: null,
    outOfOfficeUntil: null,
    escalated: false,
    country: 'AE',
    tz: 'Asia/Dubai',
  }
  const rules = {
    firstAfterWorkingDays: 1,
    everyWorkingDays: 2,
    max: 3,
    skipOutOfOffice: true,
    noFridayAfter: null,
  }
  it('chaser 1 the working day before reply-by, chaser 2 on it, then escalate', () => {
    const first = planNextChase({
      recipient: r,
      rules: rules as never,
      now: new Date('2025-11-12T06:00:00Z'),
      holidays: [],
      weekends: W,
      tenderOffsets: [-1, 0],
    })
    expect(first).toEqual({ kind: 'wait', until: '2025-11-13', reason: 'not_due' })
    const due1 = planNextChase({
      recipient: r,
      rules: rules as never,
      now: new Date('2025-11-13T06:00:00Z'),
      holidays: [],
      weekends: W,
      tenderOffsets: [-1, 0],
    })
    expect(due1).toEqual({ kind: 'chase', n: 1, dueDate: '2025-11-13' })
    const due2 = planNextChase({
      recipient: { ...r, chasersSent: 1, lastChasedAt: new Date('2025-11-13T06:00:00Z') },
      rules: rules as never,
      now: new Date('2025-11-14T06:00:00Z'),
      holidays: [],
      weekends: W,
      tenderOffsets: [-1, 0],
    })
    expect(due2).toEqual({ kind: 'chase', n: 2, dueDate: '2025-11-14' })
    expect(
      planNextChase({
        recipient: { ...r, chasersSent: 2 },
        rules: rules as never,
        now: new Date('2025-11-17T06:00:00Z'),
        holidays: [],
        weekends: W,
        tenderOffsets: [-1, 0],
      })
    ).toEqual({ kind: 'escalate' })
  })
  it('without tender offsets nothing changes', () => {
    const a = planNextChase({
      recipient: r,
      rules: rules as never,
      now: new Date('2025-11-13T06:00:00Z'),
      holidays: [],
      weekends: W,
    })
    const b = planNextChase({
      recipient: r,
      rules: rules as never,
      now: new Date('2025-11-13T06:00:00Z'),
      holidays: [],
      weekends: W,
      tenderOffsets: null,
    })
    expect(a).toEqual(b)
  })
})
