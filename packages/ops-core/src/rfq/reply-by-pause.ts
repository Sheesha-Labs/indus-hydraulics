import {
  addWorkingDays,
  workingDaysBetween,
  type HolidayRow,
  type WeekendTable,
} from '../calendar/working-day'
import { dateKey } from '../calendar/zoned'
import { parseDay } from './chasers'

/**
 * A supplier's question pauses its reply-by until the answer is shared (S14-T05, board 64: "A question pauses the
 * supplier's reply-by date until the answer is sent, so it is not counted late"). Pure.
 *
 *   resumed = the later of: the old reply-by moved by the working days the question was open, and the day the answer
 *             was shared plus `minWorkingDays` working days (the supplier always has time to use the answer)
 *
 * Board 64: asked Wed 16 Sep, answer shared Thu 17 Sep, reply-by Fri 18 Sep → Mon 21 Sep.
 */
export function resumeReplyBy(i: {
  /** YYYY-MM-DD */
  replyByBeforePause: string
  /** YYYY-MM-DD the question arrived (supplier-local). */
  pausedOn: string
  /** YYYY-MM-DD the answer was shared. */
  sharedOn: string
  country: string
  holidays: readonly HolidayRow[]
  weekends: WeekendTable
  minWorkingDays: number
}): string {
  const cal = [i.country, i.holidays, i.weekends] as const
  const open = workingDaysBetween(parseDay(i.pausedOn), parseDay(i.sharedOn), ...cal)
  const moved = dateKey(
    open > 0
      ? addWorkingDays(parseDay(i.replyByBeforePause), open, ...cal)
      : parseDay(i.replyByBeforePause)
  )
  const floor = dateKey(addWorkingDays(parseDay(i.sharedOn), i.minWorkingDays, ...cal))
  return moved > floor ? moved : floor
}
