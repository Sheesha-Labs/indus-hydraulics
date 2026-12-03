import { INTAKE_EVENT_NAME } from '@indus/intake'
import { defineOpsFunction } from '../define'
import { runIntake } from './intake-run'

/**
 * ops.intake.consume (S19-T03, C25, ADR-23): the fast path. The website sends `ops/intake.received` (event id
 * `intake:<outbox id>`) after its transaction commits; this turns the row into Ops records. Live lane; retries 4
 * (each step idempotent); exempt from pause (recording is internal; the acknowledgement and every other
 * external effect it requests wait in their own actions).
 */
export const intakeConsume = defineOpsFunction(
  {
    id: 'ops.intake.consume',
    lane: 'live',
    retries: 4,
    idempotency: 'event.data.id',
    pause: 'exempt',
  },
  { event: INTAKE_EVENT_NAME },
  async ({ event, step }) => runIntake(step, String(event.data.id))
)
