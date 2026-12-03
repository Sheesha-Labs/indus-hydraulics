import { checkIntakeHealth, checkQuietIntake } from '../../server/intake/health'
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
  async ({ step }) => {
    const h = await step.run('check', async () => {
      const r = await checkIntakeHealth()
      return { state: r.state, since: r.since?.toISOString() ?? null, changed: r.changed }
    })
    // S21-T04: on route ops, a website silent for 26 desk hours (one notification, resolved by the next submission).
    const quiet = await step.run('quiet', () => checkQuietIntake())
    return { ...h, quiet: quiet.quiet }
  }
)
