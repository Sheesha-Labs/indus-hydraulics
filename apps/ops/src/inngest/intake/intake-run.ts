import { announce, fillBatch, requestFollowUps } from '../../server/intake/follow-up'
import { processIntakeEvent, type FollowUp } from '../../server/intake/process'
import type { OpsHandlerContext } from '../define'

/**
 * One outbox row through Ops (shared by ops.intake.consume and ops.intake.sweep): the records in one step
 * (idempotent: the claim and the records commit together), then each follow-up in its own step so a retry
 * repeats only what failed. `prefix` keeps step ids unique when the sweep handles several rows in one run.
 */
export async function runIntake(
  step: OpsHandlerContext['step'],
  id: string,
  prefix = ''
): Promise<{ status: string; submissionId?: string | null }> {
  const out = await step.run(`${prefix}process`, () => processIntakeEvent(id))
  if (out.status !== 'recorded') return out
  const f = out.followUp as FollowUp
  await step.run(`${prefix}fill`, () => fillBatch(f))
  await step.run(`${prefix}announce`, () => announce(f))
  await step.run(`${prefix}requests`, () => requestFollowUps(f))
  return { status: out.status, submissionId: out.submissionId }
}
