import 'server-only'
import * as Sentry from '@sentry/nextjs'
import { opsDb } from '@indus/ops-db'
import { CONNECTION_ALERT } from '../../data/health'

/**
 * S37-T07 (ADR-24): `ops_app` connections above the alert line raise one Sentry issue (a stable fingerprint, so a
 * busy hour is one issue with many events, not many issues). Checked by the heartbeat every 10 minutes as well as by
 * a signed-in `GET /api/health`, so the alert does not depend on anyone opening the health page.
 */
export const CONNECTION_FINGERPRINT = ['ops-app-connections'] as const

export async function opsAppConnections(): Promise<number> {
  const [r] = await opsDb.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename = 'ops_app'`
  )
  return r?.n ?? 0
}

export function reportConnections(n: number, job: string): boolean {
  if (n <= CONNECTION_ALERT) return false
  Sentry.captureMessage('ops_app connections above the alert line', {
    level: 'warning',
    tags: { job },
    fingerprint: [...CONNECTION_FINGERPRINT],
    extra: { opsAppConnections: n, alertAbove: CONNECTION_ALERT },
  })
  return true
}
