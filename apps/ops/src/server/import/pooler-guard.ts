import 'server-only'
import { opsDb } from '@indus/ops-db'

/**
 * The pooler guard (S20-T02a, ADR-04; the October outages). Before each import step: if ops_app holds more than 10
 * connections or the database more than 45 backends, the step waits five minutes and checks again. The import also
 * refuses to start unless the person ticked "No storefront deploy or IndexNow submission in the last hour" within
 * the last ten minutes. Raw SQL is the only way to read pg_stat_activity; it takes no input.
 */
export const OPS_APP_LIMIT = 10
export const TOTAL_LIMIT = 45
export const CONFIRMATION_MAX_AGE_MS = 10 * 60_000

export async function poolerReading(): Promise<{ opsApp: number; total: number; busy: boolean }> {
  const rows = await opsDb.$queryRaw<Array<{ ops_app: bigint; total: bigint }>>`
    SELECT count(*) FILTER (WHERE usename = 'ops_app')::bigint AS ops_app, count(*)::bigint AS total
    FROM pg_stat_activity WHERE backend_type = 'client backend'`
  const opsApp = Number(rows[0]?.ops_app ?? 0)
  const total = Number(rows[0]?.total ?? 0)
  return { opsApp, total, busy: opsApp > OPS_APP_LIMIT || total > TOTAL_LIMIT }
}

export function confirmationFresh(confirmedAt: Date | null, now = new Date()): boolean {
  return !!confirmedAt && now.getTime() - confirmedAt.getTime() <= CONFIRMATION_MAX_AGE_MS
}
