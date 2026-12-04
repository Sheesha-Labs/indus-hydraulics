import { describe, expect, it } from 'vitest'
import { effectiveProbability, pipelineColumn } from './probabilities'
import { outcomeOf, priceGapPct, winRate } from './outcomes'
import { monthKey, monthKeys, periodStart } from './periods'
import { ageingBucket, ruleSentence, type ReportSla } from './sla'
import { workingMinutesBetween } from './working-time'

const SLA: ReportSla = {
  supplierRfq: { basis: 'reply_by', graceWorkingDays: 0 },
  quotationNotSent: { afterWorkingDaysFromLastSupplierQuote: 2 },
  linesToReview: { afterWorkingHours: 4 },
  callback: { afterWorkingHours: 1 },
  proposalWaiting: { afterWorkingHours: 8 },
  advanceUnpaid: { afterDaysFromProforma: 7 },
  invoice: { basis: 'due_date' },
  inspectionRelease: { afterWorkingDaysFromScheduled: 1 },
}

describe('reports · rules', () => {
  it('prints the SLA from settings, pluralised', () => {
    const s = ruleSentence(SLA)
    expect(
      s.startsWith(
        "Supplier RFQ overdue after the supplier's reply time · quotation after 2 working days from last supplier quote"
      )
    ).toBe(true)
    expect(s).toContain('call-back after 1 working hour ·')
    expect(
      ruleSentence({ ...SLA, supplierRfq: { basis: 'reply_by', graceWorkingDays: 1 } })
    ).toMatch(/^Supplier RFQ overdue 1 working day after/)
  })
  it('ageing buckets', () => {
    expect([30, 1500, 5000, 20000].map(ageingBucket)).toEqual([
      '< 1 day',
      '1–3 days',
      '3–7 days',
      '> 7 days',
    ])
  })
  it('C7 pipeline columns; a quotation probability overrides the stage', () => {
    expect(
      ['new', 'qualifying', 'sourcing', 'quotes_in', 'pricing', 'quoted', 'negotiation', 'won'].map(
        pipelineColumn
      )
    ).toEqual([
      'enquiry',
      'enquiry',
      'sourcing',
      'quotes_in',
      'quotes_in',
      'quoted',
      'negotiation',
      null,
    ])
    expect(effectiveProbability(55, 80)).toBe(80)
    expect(effectiveProbability(55, null)).toBe(55)
  })
  it('outcomes: won, lost, lapsed after validity + lapse days, open; price gap sign; win rate', () => {
    const now = new Date('2026-12-04T00:00:00Z')
    expect(outcomeOf({ stage: 'won' }, null, now, 30)).toBe('won')
    expect(outcomeOf({ stage: 'lost' }, null, now, 30)).toBe('lost')
    expect(outcomeOf({ stage: 'quoted' }, { validUntil: new Date('2026-10-01') }, now, 30)).toBe(
      'lapsed'
    )
    expect(outcomeOf({ stage: 'quoted' }, { validUntil: new Date('2026-11-20') }, now, 30)).toBe(
      'open'
    )
    expect(priceGapPct(90, 100)).toBe(-10)
    expect(priceGapPct(null, 100)).toBeNull()
    expect(winRate({ won: 3, lost: 1, lapsed: 0 })).toBe(75)
    expect(winRate({ won: 0, lost: 0, lapsed: 0 })).toBeNull()
  })
  it('periods and months in Dubai', () => {
    const now = new Date('2026-12-04T08:00:00Z')
    expect(periodStart('quarter', now).toISOString()).toBe('2026-09-30T20:00:00.000Z')
    expect(monthKey(periodStart('6m', now))).toBe('2026-07')
    expect(monthKeys(periodStart('12m', now), now)).toHaveLength(12)
  })
  it('working minutes: desk hours on working days, Ramadan hours from the row', () => {
    const W = { default: [0, 6], byCountry: { AE: [0, 6] } }
    const base = {
      country: 'AE',
      tz: 'Asia/Dubai',
      weekends: W,
      hours: { start: '09:00', end: '18:00' },
      ramadanHours: { start: '10:00', end: '15:00' },
    }
    // Thu 10:00 → Mon 10:00 Dubai: Thu 8 h + Fri 9 h + Mon 1 h = 18 h.
    expect(
      workingMinutesBetween(new Date('2026-12-03T06:00:00Z'), new Date('2026-12-07T06:00:00Z'), {
        ...base,
        holidays: [],
      })
    ).toBe(18 * 60)
    // A public holiday on Fri takes its 9 h out.
    expect(
      workingMinutesBetween(new Date('2026-12-03T06:00:00Z'), new Date('2026-12-07T06:00:00Z'), {
        ...base,
        holidays: [{ country: 'AE', date: '2026-12-04', kind: 'public_holiday' }],
      })
    ).toBe(9 * 60)
    // A Ramadan Fri counts 10:00–15:00 only.
    expect(
      workingMinutesBetween(new Date('2026-12-03T06:00:00Z'), new Date('2026-12-07T06:00:00Z'), {
        ...base,
        holidays: [
          {
            country: 'AE',
            date: '2026-12-04',
            kind: 'ramadan',
            hoursStart: '10:00',
            hoursEnd: '15:00',
          },
        ],
      })
    ).toBe(14 * 60)
    expect(
      workingMinutesBetween(new Date('2026-12-07T06:00:00Z'), new Date('2026-12-03T06:00:00Z'), {
        ...base,
        holidays: [],
      })
    ).toBe(0)
  })
})
