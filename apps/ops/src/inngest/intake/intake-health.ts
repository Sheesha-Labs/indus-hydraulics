import { checkIntakeHealth } from '../../server/intake/health'
import { defineOpsFunction } from '../define'

/**
 * ops.intake.health (S19-T03, board 238): every five minutes, "form not reaching Operations" when the oldest
 * unconsumed outbox row is older than intake.alerts.silenceMinutes; resolved when the backlog clears. Reads, one
 * notification and the monitor row. House lane; retries 0 (the next run is five minutes away); exempt from pause
 * (it only reports).
 */
export const intakeHealth = defineOpsFunction(
  { id: 'ops.intake.health', lane: 'house', retries: 0, pause: 'exempt' },
  { cron: '*/5 * * * *' },
  async ({ step }) =>
    step.run('check', async () => {
      const h = await checkIntakeHealth()
      return { state: h.state, since: h.since?.toISOString() ?? null, changed: h.changed }
    })
)
