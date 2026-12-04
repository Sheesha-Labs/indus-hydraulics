import * as Sentry from '@sentry/nextjs'
import { CONNECTION_ALERT, getHealthReadings } from '../../../data/health'
import { AccessError, requireOpsUser } from '../../../lib/access'
import { getCircuit } from '../../../server/integrations/provider-circuit'
import { systemStateInputs } from '../../../server/integrations/system-states'

export const dynamic = 'force-dynamic'

/**
 * Signed-in health (S00; S04-T09 adds the mailboxes and the send queue; S05-T09 the Assistant's switches,
 * spend, AI calls in the last hour and the mail pipeline's p50 / p95 latency). Above 12 ops_app connections the
 * shared pooler budget is at risk (ADR-04): the response says so and Sentry hears about it.
 */
export async function GET() {
  try {
    await requireOpsUser()
  } catch (error) {
    if (error instanceof AccessError)
      return Response.json({ error: 'Sign in required' }, { status: 401 })
    throw error
  }
  const {
    opsAppConnections,
    inngestHeartbeatAt,
    mailboxes,
    sendQueue,
    assistant,
    aiCallsLastHour,
    mailLatency,
  } = await getHealthReadings()
  // S36-T01 (board 220): the AI circuit, Zoho and today's FX, and which system states are active.
  const [circuit, system] = await Promise.all([getCircuit('anthropic', true), systemStateInputs()])
  const alert = opsAppConnections > CONNECTION_ALERT
  if (alert) {
    Sentry.captureMessage('ops_app connections above the alert line', {
      level: 'warning',
      tags: { job: 'health' },
      extra: { opsAppConnections },
    })
  }
  return Response.json({
    db: { opsAppConnections, alert },
    inngestHeartbeatAt,
    mailboxes,
    sendQueue,
    assistant,
    aiCallsLastHour,
    mailLatency,
    aiCircuit: {
      state: circuit.state,
      openedAt: circuit.openedAt,
      nextProbeAt: circuit.nextProbeAt,
    },
    zoho: system.zoho?.state ?? 'ok',
    fx: { late: system.fxLatest !== undefined, latestRateDate: system.fxLatest ?? null },
    activeStates: [
      ...(system.ai ? ['ai_provider_unavailable'] : []),
      ...(system.zoho ? [`zoho_${system.zoho.state}`] : []),
      ...(system.fxLatest !== undefined ? ['fx_stale'] : []),
    ],
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? 'local',
  })
}
