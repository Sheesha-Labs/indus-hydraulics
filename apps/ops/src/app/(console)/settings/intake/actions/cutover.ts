'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { defineAction } from '../../../../../lib/define-action'
import {
  replayQueuedSubmissions,
  rollbackIntake,
  setCutoverStepStatus,
  signOffCutoverStep,
} from '../../../../../server/settings/cutover'
import { switchIntake, verifyLiveTest } from '../../../../../server/intake/switch'

/**
 * Board 237 (S21-T01): the cutover checklist. The Owner or the Helper runs the steps; only the Owner signs off
 * steps 2 and 7 (checked in the server module, never from the client). Each change writes its activity row in
 * its own transaction there.
 */
const PATH = '/settings/intake/cutover'
const KEY = z.enum([
  'coverage',
  'numbering',
  'legacy_import',
  'intake_switch',
  'admin_menu',
  'quote_crons',
  'admin_screens',
])
const evidence = z.object({
  note: z.string().trim().max(500).optional(),
  links: z
    .array(
      z.object({ label: z.string().trim().min(1).max(80), href: z.string().trim().min(1).max(500) })
    )
    .max(5)
    .optional(),
})

export const setCutoverStepStatusAction = defineAction({
  name: 'cutover.step_status',
  schema: z.object({
    key: KEY,
    status: z.enum(['in_progress', 'done']),
    evidence: evidence.optional(),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await setCutoverStepStatus(ctx.user, {
      key: i.key,
      status: i.status,
      ...(i.evidence ? { evidence: stripUndefined(i.evidence) } : {}),
    })
    revalidatePath(PATH)
    return out
  },
})

export const signOffCutoverStepAction = defineAction({
  name: 'cutover.signoff',
  schema: z.object({ key: KEY }),
  roles: ['owner'],
  handler: async (i, ctx) => {
    const out = await signOffCutoverStep(ctx.user, { key: i.key })
    revalidatePath(PATH)
    return out
  },
})

export const rollbackIntakeAction = defineAction({
  name: 'cutover.rollback_intake',
  schema: z.object({
    reason: z.string().trim().min(5, 'Give the reason (5 characters or more).').max(300),
  }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await rollbackIntake(ctx.user, { reason: i.reason })
    revalidatePath(PATH)
    revalidatePath('/settings/intake')
    return out
  },
})

export const replayQueuedSubmissionsAction = defineAction({
  name: 'cutover.replay',
  schema: z.object({}),
  roles: ['owner', 'helper'],
  handler: async () => ({ sent: await replayQueuedSubmissions() }),
})

function stripUndefined(e: z.output<typeof evidence>): {
  note?: string
  links?: Array<{ label: string; href: string }>
} {
  return { ...(e.note ? { note: e.note } : {}), ...(e.links?.length ? { links: e.links } : {}) }
}

/** S21-T04: switch website intake to Operations (preconditions listed when any fails). */
export const switchIntakeToOpsAction = defineAction({
  name: 'cutover.switch_intake',
  schema: z.object({}),
  roles: ['owner', 'helper'],
  handler: async (_i, ctx) => {
    const out = await switchIntake(ctx.user, { to: 'ops' })
    revalidatePath(PATH)
    revalidatePath('/settings/intake')
    return out
  },
})

/** S21-T04: has the TEST INTAKE submission arrived, and did it round-trip? Read-mostly; a pass marks step 4. */
export const verifyIntakeTestAction = defineAction({
  name: 'cutover.verify_intake_test',
  schema: z.object({ since: z.iso.datetime() }),
  roles: ['owner', 'helper'],
  handler: async (i, ctx) => {
    const out = await verifyLiveTest(ctx.user, { since: i.since })
    if (out.state === 'checked' && out.passed) revalidatePath(PATH)
    return out
  },
})
