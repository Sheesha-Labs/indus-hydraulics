import 'server-only'
import type { Prisma } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'

/**
 * The Owner's override of a model-only finding (S12-T01b, ADR-13): with a reason of at least ten characters,
 * logged on the run and in the activity trail. A deterministic finding can never be overridden (the text must
 * change), and a model that could not answer is retried, not overridden.
 */
export const OVERRIDE_DETERMINISTIC =
  'A client or supplier detail was found word for word. Change the text; this cannot be overridden.'
export const OVERRIDE_ERROR = 'The model check did not run. Run it again instead of overriding it.'

export async function overrideIdentifierCheck(
  tx: Prisma.TransactionClient,
  input: { runId: string; reason: string },
  user: { id: string; role: string },
  now = new Date()
): Promise<{
  runId: string
  enquiryId: string | null
  subjectType: string | null
  subjectId: string | null
}> {
  if (user.role !== 'owner') throw new SafeError('Only the Owner can override an identifier check.')
  const run = await tx.identifierCheckRun.findUnique({
    where: { id: input.runId },
    select: {
      id: true,
      passed: true,
      deterministicFindings: true,
      modelVerdict: true,
      overrideReason: true,
      enquiryId: true,
      subjectType: true,
      subjectId: true,
    },
  })
  if (!run) throw new SafeError('That check is no longer here.')
  if (run.passed || run.overrideReason) throw new SafeError('This check has nothing to override.')
  if (Array.isArray(run.deterministicFindings) && run.deterministicFindings.length)
    throw new SafeError(OVERRIDE_DETERMINISTIC)
  if (run.modelVerdict === 'error') throw new SafeError(OVERRIDE_ERROR)
  await tx.identifierCheckRun.update({
    where: { id: run.id },
    data: { overrideReason: input.reason.trim(), overriddenById: user.id, overriddenAt: now },
    select: { id: true },
  })
  return {
    runId: run.id,
    enquiryId: run.enquiryId,
    subjectType: run.subjectType,
    subjectId: run.subjectId,
  }
}
