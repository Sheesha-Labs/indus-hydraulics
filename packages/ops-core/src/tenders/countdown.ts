/**
 * The tender header's countdown chip (board 172 "Closes in 5 d 22 h"). Bad within the closing-day alert
 * window (settings `tenders.closing_day_alert_hours`, default 24), warn within a week, neutral before that;
 * "Closed" once the closing time has passed. Pure: the clock is an argument.
 */
export interface Countdown {
  days: number
  hours: number
  minutes: number
  closed: boolean
  tone: 'warn' | 'bad' | 'n'
  label: string
}

const WEEK_HOURS = 7 * 24

export function countdown(closingAt: Date, now: Date, alertHours = 24): Countdown {
  const ms = closingAt.getTime() - now.getTime()
  if (ms <= 0) return { days: 0, hours: 0, minutes: 0, closed: true, tone: 'bad', label: 'Closed' }
  const totalMinutes = Math.floor(ms / 60_000)
  const days = Math.floor(totalMinutes / 1440)
  const hours = Math.floor((totalMinutes % 1440) / 60)
  const minutes = totalMinutes % 60
  const leftHours = ms / 3_600_000
  const tone = leftHours <= alertHours ? 'bad' : leftHours <= WEEK_HOURS ? 'warn' : 'n'
  const label =
    days > 0
      ? `Closes in ${days} d ${hours} h`
      : hours > 0
        ? `Closes in ${hours} h ${minutes} m`
        : `Closes in ${Math.max(1, minutes)} m`
  return { days, hours, minutes, closed: false, tone, label }
}
