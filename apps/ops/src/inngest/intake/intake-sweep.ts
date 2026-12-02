import { listUnconsumed } from '../../server/intake/inbox'
import { defineOpsFunction } from '../define'
import { runIntake } from './intake-run'

/**
 * ops.intake.sweep (S19-T03): every two minutes, the safety net. Any outbox row older than two minutes and not
 * consumed (the event was lost, Inngest was down, consume failed) is processed here, each in its own steps; up
 * to 50 a run, oldest first. A row the fast path consumes meanwhile is skipped by the claim. House lane, one at a
 * time; retries 1; exempt from pause like consume.
 */
const SWEEP_AGE_MS = 2 * 60_000

export const intakeSweep = defineOpsFunction(
  { id: 'ops.intake.sweep', lane: 'house', retries: 1, pause: 'exempt' },
  { cron: '*/2 * * * *' },
  async ({ step }) => {
    const rows = await step.run('list', () =>
      listUnconsumed(new Date(Date.now() - SWEEP_AGE_MS), 50).then((r) => r.map((x) => x.id))
    )
    const out: Array<{ id: string; status: string }> = []
    for (const id of rows) {
      const r = await runIntake(step, id, `${id}:`)
      out.push({ id, status: r.status })
    }
    return { swept: out.length, out }
  }
)
