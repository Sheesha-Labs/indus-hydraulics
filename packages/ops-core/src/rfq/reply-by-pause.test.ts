import { describe, expect, it } from 'vitest'
import { DEFAULT_COUNTRY_WEEKENDS } from '../calendar/weekends'
import { resumeReplyBy } from './reply-by-pause'

const base = { country: 'AE', holidays: [], weekends: DEFAULT_COUNTRY_WEEKENDS, minWorkingDays: 2 }

describe('resumeReplyBy · board 64', () => {
  it.each([
    [
      'board 64: asked Wed 16 Sep, shared Thu 17 Sep, reply-by Fri 18 Sep → Mon 21 Sep',
      '2026-09-18',
      '2026-09-16',
      '2026-09-17',
      '2026-09-21',
    ],
    [
      'answered the same day: the floor of 2 working days decides',
      '2026-09-18',
      '2026-09-16',
      '2026-09-16',
      '2026-09-18',
    ],
    [
      'open a week: reply-by moves by the working days it was open',
      '2026-09-30',
      '2026-09-14',
      '2026-09-21',
      '2026-10-07',
    ],
    [
      'shared after the old reply-by: never earlier than shared + 2',
      '2026-09-15',
      '2026-09-14',
      '2026-09-24',
      '2026-09-28',
    ],
    [
      'a weekend inside the pause is not counted',
      '2026-09-22',
      '2026-09-18',
      '2026-09-21',
      '2026-09-23',
    ],
  ])('%s', (_name, replyBy, paused, shared, want) => {
    expect(
      resumeReplyBy({ ...base, replyByBeforePause: replyBy, pausedOn: paused, sharedOn: shared })
    ).toBe(want)
  })

  it('a Saudi supplier counts its own working days', () => {
    // Fri–Sat weekend: shared Thu 17 Sep + 2 → Mon 21 Sep (Sun 20 is working).
    expect(
      resumeReplyBy({
        ...base,
        country: 'SA',
        replyByBeforePause: '2026-09-17',
        pausedOn: '2026-09-17',
        sharedOn: '2026-09-17',
      })
    ).toBe('2026-09-21')
  })

  it('no minimum: the moved date alone', () => {
    expect(
      resumeReplyBy({
        ...base,
        minWorkingDays: 0,
        replyByBeforePause: '2026-09-18',
        pausedOn: '2026-09-16',
        sharedOn: '2026-09-17',
      })
    ).toBe('2026-09-21')
  })
})
