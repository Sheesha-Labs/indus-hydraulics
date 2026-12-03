import 'server-only'
import { opsDb } from '@indus/ops-db'

/**
 * Zoho call budget (S20-T01, 08-map-integrations §4.2). Zoho allows 100 calls a minute per organisation, a daily
 * allowance by plan and 10 concurrent calls. Ops keeps headroom for people working in Zoho: 60 a minute and 3 at
 * once in this process (Inngest also runs one Zoho function at a time per organisation), and a daily counter in
 * integration_connection.cursor.daily with notices at 70 % and 90 % of `zoho.dailyCallLimit`.
 */
export const ZOHO_PER_MINUTE = 60
export const ZOHO_CONCURRENCY = 3
export const DAILY_THRESHOLDS = [70, 90] as const

type Sleep = (ms: number) => Promise<void>
const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** A sliding one-minute window plus a concurrency gate. One per process. */
export class ZohoBucket {
  private calls: number[] = []
  private inFlight = 0
  private readonly waiters: Array<() => void> = []

  constructor(
    private readonly perMinute = ZOHO_PER_MINUTE,
    private readonly concurrency = ZOHO_CONCURRENCY,
    private readonly now: () => number = Date.now,
    private readonly sleep: Sleep = realSleep
  ) {}

  async acquire(): Promise<() => void> {
    while (this.inFlight >= this.concurrency) await new Promise<void>((r) => this.waiters.push(r))
    this.inFlight += 1
    for (;;) {
      const t = this.now()
      this.calls = this.calls.filter((c) => t - c < 60_000)
      if (this.calls.length < this.perMinute) break
      await this.sleep(60_000 - (t - this.calls[0]!) + 5)
    }
    this.calls.push(this.now())
    let released = false
    return () => {
      if (released) return
      released = true
      this.inFlight -= 1
      this.waiters.shift()?.()
    }
  }
}

export const zohoBucket = new ZohoBucket()

/** The Gulf calendar date, the day Zoho's allowance is counted against. */
export function dubaiDate(at: number): string {
  return new Date(at + 4 * 3_600_000).toISOString().slice(0, 10)
}

/** Which threshold (70 or 90) this count crossed for the first time today, if any. */
export function crossedThreshold(
  count: number,
  limit: number,
  alreadyNotified: readonly number[]
): (typeof DAILY_THRESHOLDS)[number] | null {
  for (const pct of [...DAILY_THRESHOLDS].reverse())
    if (count * 100 >= limit * pct && !alreadyNotified.includes(pct)) return pct
  return null
}

/**
 * Count one call against today's allowance. One UPDATE … RETURNING (raw SQL on purpose: an atomic jsonb increment
 * that resets at the Gulf day boundary, with no read-modify-write race between instances). Returns the new count
 * and the threshold first crossed, or refuses when the allowance is spent.
 */
export async function countDailyCall(
  limit: number,
  now = Date.now()
): Promise<{ count: number; crossed: 70 | 90 | null; over: boolean }> {
  const today = dubaiDate(now)
  const rows = await opsDb.$queryRaw<Array<{ count: number; notified: number[] | null }>>`
    UPDATE ops.integration_connection
    SET cursor = jsonb_set(
      cursor,
      '{daily}',
      CASE WHEN cursor->'daily'->>'date' = ${today}
        THEN jsonb_set(cursor->'daily', '{count}', to_jsonb(COALESCE((cursor->'daily'->>'count')::int, 0) + 1))
        ELSE jsonb_build_object('date', ${today}::text, 'count', 1, 'notified', '[]'::jsonb)
      END,
      true
    )
    WHERE provider = 'zoho_books'
    RETURNING (cursor->'daily'->>'count')::int AS count,
              ARRAY(SELECT jsonb_array_elements_text(COALESCE(cursor->'daily'->'notified', '[]'::jsonb))::int) AS notified`
  const row = rows[0]
  if (!row) return { count: 0, crossed: null, over: false }
  const crossed = crossedThreshold(row.count, limit, row.notified ?? [])
  if (crossed) {
    await opsDb.$executeRaw`
      UPDATE ops.integration_connection
      SET cursor = jsonb_set(cursor, '{daily,notified}', COALESCE(cursor->'daily'->'notified', '[]'::jsonb) || to_jsonb(${crossed}::int))
      WHERE provider = 'zoho_books'`
  }
  return { count: row.count, crossed, over: row.count > limit }
}
