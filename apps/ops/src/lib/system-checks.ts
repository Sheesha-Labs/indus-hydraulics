/**
 * S36-T01 (board 220): when Zoho counts as failing or degraded, and when the day's CBUAE rates count as late.
 * Pure; the server reads the rows and the calendar.
 */
export type ZohoConn = {
  status: string
  lastSyncAt: Date | null
  lastError: string | null
  updatedAt: Date
}

/** Zoho's 429 / code 1070: it is limiting requests, which slows sync but does not stop it. */
export const isRateLimit = (err: string | null) =>
  !!err && /\b429\b|\b1070\b|too many requests/i.test(err)

export function zohoStateOf(
  c: ZohoConn | null,
  now: Date,
  opts: { workingHours: boolean; failingAfterMinutes: number }
): { state: 'failing'; since: Date; message: string | null } | { state: 'degraded' } | null {
  if (!c || c.status === 'not_connected' || c.status === 'paused') return null
  if (c.status === 'error' || c.status === 'disconnected')
    return { state: 'failing', since: c.lastSyncAt ?? c.updatedAt, message: c.lastError }
  const late =
    opts.workingHours &&
    c.lastSyncAt !== null &&
    now.getTime() - c.lastSyncAt.getTime() > opts.failingAfterMinutes * 60_000
  if (late) return { state: 'failing', since: c.lastSyncAt!, message: c.lastError }
  if (c.status === 'degraded' || isRateLimit(c.lastError)) return { state: 'degraded' }
  return null
}

/** Minutes past midnight in Dubai. */
const dubaiMinutes = (at: Date) => {
  const l = new Date(at.getTime() + 4 * 3_600_000)
  return l.getUTCHours() * 60 + l.getUTCMinutes()
}

export function fxStale(
  now: Date,
  opts: { workingDay: boolean; staleAfter: string; haveToday: boolean }
): boolean {
  if (!opts.workingDay || opts.haveToday) return false
  const [h, m] = opts.staleAfter.split(':').map(Number)
  return dubaiMinutes(now) >= h! * 60 + m!
}

/** Today's date in Dubai, YYYY-MM-DD. */
export const dubaiDateKey = (at: Date) =>
  new Date(at.getTime() + 4 * 3_600_000).toISOString().slice(0, 10)
