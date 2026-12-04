import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { opsDb } from '@indus/ops-db'
import {
  addWorkingDays,
  instantAt,
  wallTime,
  workingMinutesBetween,
  type HolidayRow,
  type WeekendTable,
} from '@indus/ops-core'
import { localDatabaseUrl } from '../../server/mail-send/testing/fixture'

/**
 * SQL/TypeScript calendar parity (S33-T01): ops.add_working_days and ops.working_minutes_between must agree with
 * packages/ops-core on the same holidays, weekends and desk hours, read from the same rows. 40 cases: weekends, a
 * UAE public holiday run, Ramadan hours, crossing midnight, a Friday–Saturday weekend country and a buyer zone.
 */
const DB_URL = localDatabaseUrl()

type AddCase = [from: string, days: number, country: string, tz: string]
type MinCase = [from: string, to: string, country: string, tz: string]

const ADD: AddCase[] = [
  ['2026-12-04T10:00:00+04:00', 0, 'AE', 'Asia/Dubai'], // Friday, working
  ['2026-12-04T10:00:00+04:00', 1, 'AE', 'Asia/Dubai'], // over the weekend
  ['2026-12-05T09:30:00+04:00', 0, 'AE', 'Asia/Dubai'], // Saturday → Monday
  ['2026-12-01T12:00:00+04:00', 1, 'AE', 'Asia/Dubai'], // into National Day
  ['2026-11-27T16:00:00+04:00', 2, 'AE', 'Asia/Dubai'], // across Commemoration Day
  ['2026-12-03T08:15:00+04:00', 0, 'AE', 'Asia/Dubai'], // on a holiday
  ['2026-03-19T11:00:00+04:00', 1, 'AE', 'Asia/Dubai'], // Eid al-Fitr run
  ['2026-05-25T14:00:00+04:00', 3, 'AE', 'Asia/Dubai'], // Eid al-Adha run
  ['2026-12-31T23:30:00+04:00', 1, 'AE', 'Asia/Dubai'], // year end
  ['2026-12-03T22:30:00+00:00', 0, 'AE', 'Asia/Dubai'], // UTC evening = Dubai next day
  ['2026-12-07T07:00:00+04:00', 5, 'AE', 'Asia/Dubai'], // a working week
  ['2026-12-07T07:00:00+04:00', 10, 'AE', 'Asia/Dubai'],
  ['2026-12-03T10:00:00+03:00', 1, 'SA', 'Asia/Riyadh'], // Friday–Saturday weekend
  ['2026-12-04T10:00:00+03:00', 0, 'SA', 'Asia/Riyadh'],
  ['2026-12-05T10:00:00+03:00', 2, 'SA', 'Asia/Riyadh'],
  ['2026-12-04T09:00:00+05:30', 1, 'AE', 'Asia/Kolkata'], // buyer zone
  ['2026-12-04T23:45:00+04:00', 0, 'AE', 'Asia/Dubai'],
  ['2027-03-08T09:00:00+04:00', 1, 'AE', 'Asia/Dubai'], // last Ramadan day → Eid
  ['2027-02-10T12:00:00+04:00', 2, 'AE', 'Asia/Dubai'], // Ramadan days are working days
  ['2026-12-06T00:00:00+04:00', 0, 'AE', 'Asia/Dubai'], // Sunday midnight
]

const MIN: MinCase[] = [
  ['2026-12-07T08:00:00+04:00', '2026-12-07T10:00:00+04:00', 'AE', 'Asia/Dubai'], // before hours
  ['2026-12-07T10:00:00+04:00', '2026-12-07T12:30:00+04:00', 'AE', 'Asia/Dubai'],
  ['2026-12-07T17:00:00+04:00', '2026-12-08T10:00:00+04:00', 'AE', 'Asia/Dubai'], // overnight
  ['2026-12-04T17:00:00+04:00', '2026-12-07T10:00:00+04:00', 'AE', 'Asia/Dubai'], // over the weekend
  ['2026-12-01T09:00:00+04:00', '2026-12-04T18:00:00+04:00', 'AE', 'Asia/Dubai'], // National Day run
  ['2026-11-29T12:00:00+04:00', '2026-12-01T12:00:00+04:00', 'AE', 'Asia/Dubai'], // Commemoration Day
  ['2027-02-08T09:00:00+04:00', '2027-02-08T18:00:00+04:00', 'AE', 'Asia/Dubai'], // Ramadan hours
  ['2027-02-08T14:00:00+04:00', '2027-02-09T11:00:00+04:00', 'AE', 'Asia/Dubai'],
  ['2027-03-08T10:00:00+04:00', '2027-03-12T10:00:00+04:00', 'AE', 'Asia/Dubai'], // Ramadan → Eid
  ['2026-12-07T23:00:00+04:00', '2026-12-08T01:00:00+04:00', 'AE', 'Asia/Dubai'], // crossing midnight
  ['2026-12-07T10:00:00+04:00', '2026-12-07T10:00:00+04:00', 'AE', 'Asia/Dubai'], // empty
  ['2026-12-08T10:00:00+04:00', '2026-12-07T10:00:00+04:00', 'AE', 'Asia/Dubai'], // reversed
  ['2026-12-03T09:00:00+03:00', '2026-12-06T12:00:00+03:00', 'SA', 'Asia/Riyadh'], // Fri–Sat weekend
  ['2026-12-06T08:00:00+03:00', '2026-12-06T20:00:00+03:00', 'SA', 'Asia/Riyadh'],
  ['2026-12-07T09:00:00+05:30', '2026-12-08T09:00:00+05:30', 'AE', 'Asia/Kolkata'], // buyer zone
  ['2026-12-07T06:00:00+00:00', '2026-12-07T14:00:00+00:00', 'AE', 'Europe/London'],
  ['2026-12-07T09:00:00+04:00', '2026-12-18T18:00:00+04:00', 'AE', 'Asia/Dubai'], // two weeks
  ['2026-12-31T16:00:00+04:00', '2027-01-04T10:00:00+04:00', 'AE', 'Asia/Dubai'], // New Year
  ['2026-12-07T09:00:30+04:00', '2026-12-07T09:10:15+04:00', 'AE', 'Asia/Dubai'], // seconds
  ['2026-03-18T15:00:00+04:00', '2026-03-24T11:00:00+04:00', 'AE', 'Asia/Dubai'], // Eid al-Fitr
]

describe.skipIf(!DB_URL)('report calendar · SQL matches ops-core', () => {
  let holidays: HolidayRow[] = []
  let weekends: WeekendTable = { default: [6, 0], byCountry: {} }
  let hours = { start: '09:00', end: '18:00' }
  let ramadanHours = { start: '10:00', end: '15:00' }

  beforeAll(async () => {
    const rows = await opsDb.holiday.findMany({
      select: { country: true, date: true, kind: true, hoursStart: true, hoursEnd: true },
    })
    holidays = rows.map((h) => ({
      country: h.country.trim(),
      date: h.date.toISOString().slice(0, 10),
      kind: h.kind as HolidayRow['kind'],
      hoursStart: h.hoursStart,
      hoursEnd: h.hoursEnd,
    }))
    const settings = await opsDb.settingsEntry.findMany({
      where: { key: { in: ['calendar.country_weekends', 'send.timing'] } },
      select: { key: true, value: true },
    })
    for (const s of settings) {
      if (s.key === 'calendar.country_weekends') weekends = s.value as unknown as WeekendTable
      if (s.key === 'send.timing') {
        const v = s.value as unknown as { clientHours: typeof hours; ramadanHours: typeof ramadanHours }
        hours = v.clientHours
        ramadanHours = v.ramadanHours
      }
    }
  })

  afterAll(async () => {
    await opsDb.$disconnect()
  })

  it('has 40 cases', () => {
    expect(ADD.length + MIN.length).toBe(40)
  })

  it.each(ADD)('add_working_days(%s, %i, %s, %s)', async (from, days, country, tz) => {
    const [row] = await opsDb.$queryRaw<Array<{ at: Date }>>`
      SELECT ops.add_working_days(${new Date(from)}::timestamptz, ${days}::int, ${country}::char(2), ${tz}::text) AS at`
    const w = wallTime(new Date(from), tz)
    const day = addWorkingDays({ year: w.year, month: w.month, day: w.day }, days, country, holidays, weekends)
    const expected = new Date(instantAt(day, w.hour, w.minute, tz).getTime() + (new Date(from).getTime() % 60_000))
    expect(row!.at.toISOString()).toBe(expected.toISOString())
  })

  it.each(MIN)('working_minutes_between(%s, %s, %s, %s)', async (from, to, country, tz) => {
    const [row] = await opsDb.$queryRaw<Array<{ m: number }>>`
      SELECT ops.working_minutes_between(${new Date(from)}::timestamptz, ${new Date(to)}::timestamptz,
                                         ${country}::char(2), ${tz}::text) AS m`
    const expected = workingMinutesBetween(new Date(from), new Date(to), {
      country,
      tz,
      holidays,
      weekends,
      hours,
      ramadanHours,
    })
    expect(Number(row!.m)).toBe(expected)
  })
})
