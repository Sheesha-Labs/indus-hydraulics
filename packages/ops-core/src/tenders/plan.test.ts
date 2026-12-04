import { describe, expect, it } from 'vitest'
import type { HolidayRow, WeekendTable } from '../calendar/working-day'
import { localDateKey } from '../calendar/zoned'
import {
  DEFAULT_PLAN_OFFSETS,
  delaySummary,
  planBackwards,
  planDatesKey,
  plannedDates,
  workingDaysBefore,
  type PlanInput,
  type PlanRecipient,
} from './plan'

const WEEKENDS: WeekendTable = { default: [0, 6], byCountry: { AE: [0, 6] } }
const cal = (holidays: HolidayRow[] = []) => ({ country: 'AE', holidays, weekends: WEEKENDS })
// Thu 20 Nov 2025 12:00 Asia/Dubai = 08:00 UTC.
const CLOSING = new Date('2025-11-20T08:00:00Z')

const base = (over: Partial<PlanInput> = {}): PlanInput => ({
  closingAt: CLOSING,
  buyerTimezone: 'Asia/Dubai',
  tqDeadline: new Date('2025-11-13T10:00:00Z'),
  submissionLeadWorkingDays: 1,
  offsets: DEFAULT_PLAN_OFFSETS,
  calendar: cal(),
  actuals: {},
  recipients: [],
  now: new Date('2025-11-06T06:00:00Z'),
  ...over,
})

const dates = (i: PlanInput) =>
  Object.fromEntries(
    planBackwards(i).map((s) => [s.key, localDateKey(s.plannedAt, i.buyerTimezone)])
  )

const recipient = (over: Partial<PlanRecipient>): PlanRecipient => ({
  id: 'r',
  supplierId: 's',
  supplierName: 'Example Valve Co',
  contactName: 'A Contact',
  phone: '+971 4 000 0000',
  groupLabel: 'Seal kits',
  replyBy: new Date('2025-11-14T08:00:00Z'),
  answeredAt: null,
  closed: false,
  ...over,
})

describe('planBackwards · dates', () => {
  it('(a) the board fixture: closing Thu 20 Nov 12:00, lead 1', () => {
    expect(dates(base())).toEqual({
      supplier_rfqs_out: '2025-11-11',
      tqs_raised: '2025-11-13',
      supplier_reply_by: '2025-11-14',
      compare_and_price: '2025-11-17',
      internal_review: '2025-11-18',
      submission: '2025-11-19',
      bid_closing: '2025-11-20',
    })
  })

  it('(a) step order, labels and the submission at the closing local time', () => {
    const steps = planBackwards(base())
    expect(steps.map((s) => s.label)).toEqual([
      'Supplier RFQs out',
      'TQs raised',
      'Supplier reply-by',
      'Compare and price',
      'Internal review',
      'Submission',
      'Bid closing',
    ])
    expect(steps.find((s) => s.key === 'submission')!.plannedAt.toISOString()).toBe(
      '2025-11-19T08:00:00.000Z'
    )
    expect(steps.map((s) => s.position)).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it('(b) a UAE public holiday inside the window shifts every earlier step', () => {
    const d = dates(
      base({ calendar: cal([{ country: 'AE', date: '2025-11-17', kind: 'public_holiday' }]) })
    )
    expect(d).toMatchObject({
      submission: '2025-11-19',
      internal_review: '2025-11-18',
      compare_and_price: '2025-11-14',
      supplier_reply_by: '2025-11-13',
      supplier_rfqs_out: '2025-11-10',
    })
  })

  it('(c) closing on a Monday puts the submission on the previous Friday', () => {
    const d = dates(base({ closingAt: new Date('2025-11-24T08:00:00Z'), tqDeadline: null }))
    expect(d.submission).toBe('2025-11-21')
    expect(d.internal_review).toBe('2025-11-20')
    expect(d).not.toHaveProperty('tqs_raised')
  })

  it('(d) buyer zone Asia/Riyadh: dates in the buyer zone, submission at the buyer’s closing time', () => {
    // Thu 20 Nov 12:00 Riyadh = 09:00 UTC.
    const i = base({ closingAt: new Date('2025-11-20T09:00:00Z'), buyerTimezone: 'Asia/Riyadh' })
    const steps = planBackwards(i)
    expect(steps.find((s) => s.key === 'submission')!.plannedAt.toISOString()).toBe(
      '2025-11-19T09:00:00.000Z'
    )
    expect(dates(i).internal_review).toBe('2025-11-18')
  })

  it('(f) offsets from settings change the dates', () => {
    const d = dates(
      base({
        offsets: {
          internal_review: 1,
          compare_and_price: 2,
          supplier_reply_by: 1,
          supplier_rfqs_out: 5,
        },
        submissionLeadWorkingDays: 2,
      })
    )
    expect(d).toMatchObject({
      submission: '2025-11-18',
      internal_review: '2025-11-17',
      compare_and_price: '2025-11-13',
      supplier_reply_by: '2025-11-12',
      supplier_rfqs_out: '2025-11-05',
    })
  })

  it('workingDaysBefore: 0 on a weekend gives the Friday before', () => {
    expect(workingDaysBefore({ year: 2025, month: 11, day: 23 }, 0, cal())).toEqual({
      year: 2025,
      month: 11,
      day: 21,
    })
  })

  it('planDatesKey changes only when a date changes', () => {
    const a = planDatesKey(plannedDates(base()).map((p) => ({ key: p.key, plannedAt: p.at })))
    const b = planDatesKey(
      plannedDates(base({ now: new Date('2025-11-18T06:00:00Z') })).map((p) => ({
        key: p.key,
        plannedAt: p.at,
      }))
    )
    const c = planDatesKey(
      plannedDates(base({ closingAt: new Date('2025-11-27T08:00:00Z') })).map((p) => ({
        key: p.key,
        plannedAt: p.at,
      }))
    )
    expect(a).toBe(b)
    expect(a).not.toBe(c)
  })
})

describe('planBackwards · statuses', () => {
  // Sat 15 Nov 10:00 Dubai (the board's moment): RFQs out and TQs done, two recipients past reply-by (Fri 14).
  const now = new Date('2025-11-15T06:00:00Z')
  const late = [
    recipient({ id: 'r1', supplierId: 's1', replyBy: new Date('2025-11-14T12:00:00Z') }),
    recipient({ id: 'r2', supplierId: 's2', replyBy: new Date('2025-11-14T12:00:00Z') }),
    recipient({ id: 'r3', supplierId: 's3', answeredAt: new Date('2025-11-12T08:00:00Z') }),
    recipient({ id: 'r4', supplierId: 's4', closed: true }),
  ]
  const i = base({
    now,
    recipients: late,
    actuals: {
      supplier_rfqs_out: new Date('2025-11-10T06:00:00Z'),
      tqs_raised: new Date('2025-11-13T07:20:00Z'),
    },
  })
  const by = Object.fromEntries(planBackwards(i).map((s) => [s.key, s]))

  it('(e) done, late with lateCount from two recipients, at_risk with slack ≤ 1, planned, hard_deadline', () => {
    expect(by.supplier_rfqs_out!.status).toBe('done')
    expect(by.supplier_rfqs_out!.slackWorkingDays).toBeNull()
    expect(by.tqs_raised!.status).toBe('done')
    expect(by.supplier_reply_by).toMatchObject({ status: 'late', lateCount: 2, lateWorkingDays: 0 })
    expect(by.supplier_reply_by!.slackWorkingDays).toBe(0)
    expect(by.compare_and_price).toMatchObject({ status: 'at_risk', slackWorkingDays: 1 })
    expect(by.internal_review).toMatchObject({ status: 'planned', slackWorkingDays: 2 })
    expect(by.submission!.status).toBe('planned')
    expect(by.bid_closing).toMatchObject({ status: 'hard_deadline', slackWorkingDays: 4 })
  })

  it('reply-by is done when every live recipient answered (the latest answer)', () => {
    const steps = planBackwards(
      base({
        now,
        recipients: [
          recipient({ id: 'a', answeredAt: new Date('2025-11-12T08:00:00Z') }),
          recipient({ id: 'b', answeredAt: new Date('2025-11-13T08:00:00Z') }),
          recipient({ id: 'c', closed: true }),
        ],
      })
    )
    const reply = steps.find((s) => s.key === 'supplier_reply_by')!
    expect(reply.status).toBe('done')
    expect(reply.actualAt!.toISOString()).toBe('2025-11-13T08:00:00.000Z')
  })

  it('no RFQs sent yet: every step before its date is planned', () => {
    const steps = planBackwards(base())
    expect(steps.map((s) => s.status)).toEqual([
      'planned',
      'planned',
      'planned',
      'planned',
      'planned',
      'planned',
      'hard_deadline',
    ])
  })

  it('after closing: bid closing done at the closing time; open steps late', () => {
    const steps = planBackwards(base({ now: new Date('2025-11-21T06:00:00Z') }))
    const close = steps.find((s) => s.key === 'bid_closing')!
    expect(close.status).toBe('done')
    expect(close.actualAt!.toISOString()).toBe(CLOSING.toISOString())
    expect(steps.find((s) => s.key === 'submission')!.status).toBe('late')
  })
})

describe('delaySummary', () => {
  it('names the late recipients, projects compare and the slack to submission', () => {
    const now = new Date('2025-11-15T06:00:00Z')
    const i = base({
      now,
      recipients: [
        recipient({ id: 'r1', supplierId: 's1', replyBy: new Date('2025-11-14T12:00:00Z') }),
        recipient({ id: 'r2', supplierId: 's2', replyBy: new Date('2025-11-14T12:00:00Z') }),
      ],
    })
    const d = delaySummary(planBackwards(i), i)
    expect(d.lateRecipients.map((r) => r.recipientId)).toEqual(['r1', 'r2'])
    expect(d.lateRecipients[0]).toMatchObject({ phone: '+971 4 000 0000', groupLabel: 'Seal kits' })
    expect(localDateKey(d.projectedCompare!, 'Asia/Dubai')).toBe('2025-11-18')
    expect(d.slackToSubmission).toBe(1)
    expect(d.slips).toBe(true)
    expect(JSON.stringify(d)).not.toMatch(/client/i)
  })

  it('a late reply well before the plan does not pull compare earlier', () => {
    // Mon 10 Nov: the recipient's own reply-by (Fri 7) passed; the planned compare is Mon 17.
    const i = base({
      now: new Date('2025-11-10T06:00:00Z'),
      recipients: [recipient({ id: 'r1', replyBy: new Date('2025-11-07T12:00:00Z') })],
    })
    const d = delaySummary(planBackwards(i), i)
    expect(d.lateRecipients).toHaveLength(1)
    expect(localDateKey(d.projectedCompare!, 'Asia/Dubai')).toBe('2025-11-17')
    expect(d.slips).toBe(false)
    expect(d.slackToSubmission).toBe(2)
  })

  it('is empty when nobody is late', () => {
    const d = delaySummary(planBackwards(base()), base())
    expect(d.lateRecipients).toEqual([])
    expect(d.projectedCompare).toBeNull()
  })
})
