'use server'

import { err, ok, type OperationPreview, type Result } from '@indus/ops-core'
import * as Sentry from '@sentry/nextjs'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireOpsUser } from '../lib/access'
import { defineAction, SafeError } from '../lib/define-action'
import { isExpectedRefusal, safeMessage, SAFE_MESSAGES } from '../lib/safe-message'
import { UndoConflict } from '../server/record-ops/engine'
import {
  applyOperation,
  OperationRefused,
  planOperation,
  undoOperation,
  type OperationInput,
} from '../server/record-ops/operations'

/**
 * Link, move and merge (S31-T04, board 210). Previews are reads; applying is one action per kind with an
 * idempotency key; merges and splits are the Owner's. Undo works for 5 minutes from the server's clock.
 */
const id = z.uuid()
const operationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('move_message'), messageId: id, fromEnquiryId: id, toEnquiryId: id }),
  z.object({ kind: z.literal('move_document'), documentId: id, toEnquiryId: id }),
  z.object({ kind: z.literal('move_line'), lineId: id, toEnquiryId: id }),
  z.object({ kind: z.literal('merge_enquiries'), survivorId: id, mergedId: id }),
  z.object({
    kind: z.literal('split_enquiry'),
    enquiryId: id,
    lineIds: z.array(id).min(1).max(200),
  }),
])

function safe(e: unknown): never {
  if (e instanceof OperationRefused || e instanceof UndoConflict) throw new SafeError(e.message)
  throw e
}

export async function previewOperation(input: OperationInput): Promise<Result<OperationPreview>> {
  const parsed = operationSchema.safeParse(input)
  if (!parsed.success) return err(SAFE_MESSAGES.invalid)
  try {
    await requireOpsUser()
    return ok((await planOperation(parsed.data as OperationInput)).preview)
  } catch (e) {
    if (e instanceof OperationRefused) return err(e.message)
    if (!isExpectedRefusal(e)) Sentry.captureException(e)
    return err(safeMessage(e))
  }
}

export const applyOperationAction = defineAction({
  name: 'records.link_move_merge',
  schema: z.object({ operation: operationSchema, requestKey: z.string().min(8).max(80) }),
  roles: ['owner', 'helper'],
  idempotent: (input) => input.requestKey,
  handler: async (input, ctx) => {
    const out = await ctx
      .withTx((tx) => applyOperation(input.operation as OperationInput, ctx.user, new Date(), tx))
      .catch(safe)
    revalidatePath('/enquiries', 'layout')
    return out
  },
})

export const undoOperationAction = defineAction({
  name: 'records.undo_operation',
  schema: z.object({ id }),
  roles: ['owner', 'helper'],
  handler: async (input, ctx) => {
    await undoOperation(input.id, ctx.user).catch(safe)
    revalidatePath('/enquiries', 'layout')
    return { undone: true }
  },
})
