import { describe, expect, it } from 'vitest'
import { countdown } from './countdown'
import { milestones, zoneLabel } from './milestones'

const CLOSING = new Date('2025-11-20T08:00:00Z')

describe('countdown', () => {
  it('5 d 22 h, warn within a week', () => {
    expect(countdown(CLOSING, new Date('2025-11-14T10:00:00Z'))).toMatchObject({
      days: 5,
      hours: 22,
      closed: false,
      tone: 'warn',
      label: 'Closes in 5 d 22 h',
    })
  })
  it('neutral more than a week out', () => {
    expect(countdown(CLOSING, new Date('2025-11-01T08:00:00Z')).tone).toBe('n')
  })
  it('bad within the closing-day window', () => {
    expect(countdown(CLOSING, new Date('2025-11-19T10:00:00Z'))).toMatchObject({
      tone: 'bad',
      label: 'Closes in 22 h 0 m',
    })
    expect(countdown(CLOSING, new Date('2025-11-18T10:00:00Z'), 48).tone).toBe('bad')
    expect(countdown(CLOSING, new Date('2025-11-20T07:59:30Z')).label).toBe('Closes in 1 m')
  })
  it('past → closed', () => {
    expect(countdown(CLOSING, new Date('2025-11-20T08:00:00Z'))).toMatchObject({
      closed: true,
      label: 'Closed',
      tone: 'bad',
    })
  })
})

describe('milestones', () => {
  const t = {
    issuedAt: new Date('2025-11-06T05:00:00Z'),
    tqDeadline: new Date('2025-11-13T10:00:00Z'),
    siteVisitAt: null,
    clarificationsCloseAt: new Date('2025-11-17T10:00:00Z'),
    closingAt: CLOSING,
    buyerTimezone: 'Asia/Dubai',
    bidValidityDays: 90,
  }
  it('the six cells of board 172 and the rule up to the last passed milestone', () => {
    const cells = milestones(t, new Date('2025-11-15T06:00:00Z'))
    expect(cells.map((c) => [c.label, c.value, c.rule])).toEqual([
      ['Issued', '6 Nov', 'accent'],
      ['TQ deadline', '13 Nov 14:00', 'accent'],
      ['Site visit', 'None', 'line'],
      ['Clarifications close', '17 Nov 14:00', 'line'],
      ['Bid closing', 'Thu 20 Nov · 12:00 GST (UTC+4)', 'bad'],
      ['Bid validity', '90 days · to 18 Feb', 'line'],
    ])
  })
  it('a buyer in another zone also sees their own closing time', () => {
    const cells = milestones(
      { ...t, buyerTimezone: 'Asia/Riyadh' },
      new Date('2025-11-15T06:00:00Z')
    )
    expect(cells[4]!.sub).toBe('11:00 AST (UTC+3) for the buyer')
    expect(zoneLabel(CLOSING, 'Asia/Kolkata')).toBe('IST (UTC+5:30)')
  })
})
