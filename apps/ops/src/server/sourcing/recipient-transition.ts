import 'server-only'
import {
  canTransitionRecipient,
  type RecipientStatusValue,
  type RecipientTransitionContext,
} from '@indus/ops-core'
import type { $Enums, Prisma } from '@indus/ops-db'
import { bumpCounters, recordCounterKey } from '../assistant/live-counter'
import { writeTracked } from '../assistant/write-tracked'

/**
 * The only writer of supplier_rfq_recipient.status (S12-T07, 06-map-schema §9.3). The move is checked against the
 * ops-core machine and applied with the status it was read in (a concurrent change makes it fail, never overwrite),
 * with its activity row, and bumps the enquiry's RFQs live key. Withdrawn also leaves the supplier's statistics. Other columns that change with the status (sentAt, sendAt, the send label) ride along.
 */
export class RecipientTransitionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RecipientTransitionError'
  }
}

export async function transitionRecipient(
  tx: Prisma.TransactionClient,
  recipientId: string,
  to: RecipientStatusValue,
  opts: {
    ctx?: RecipientTransitionContext
    actor: { kind: $Enums.ActorKind; id?: string | null }
    actionId?: string | null
    data?: Omit<Prisma.SupplierRfqRecipientUpdateManyMutationInput, 'status'>
  }
): Promise<{ from: RecipientStatusValue }> {
  const r = await tx.supplierRfqRecipient.findUnique({
    where: { id: recipientId },
    select: {
      status: true,
      rfqId: true,
      rfq: { select: { enquiryId: true, enquiry: { select: { ref: true } } } },
    },
  })
  if (!r) throw new RecipientTransitionError('That supplier is no longer on the RFQ.')
  const from = r.status as RecipientStatusValue
  const check = canTransitionRecipient(from, to, opts.ctx ?? {})
  if (!check.ok) throw new RecipientTransitionError(check.reason)
  await writeTracked(
    tx,
    {
      actor: opts.actor,
      actionId: opts.actionId ?? null,
      enquiryId: r.rfq.enquiryId,
      subjectType: 'supplier_rfq_recipient',
      subjectId: recipientId,
      changes: [{ field: 'status', before: from, after: to, kind: 'status' }],
    },
    async (t) => {
      const moved = await t.supplierRfqRecipient.updateMany({
        where: { id: recipientId, status: from },
        data: {
          // Withdrawn leaves the supplier's statistics unless the caller says otherwise (S14: a supplier dropped
          // after three chasers with no reply still counts as a no-reply).
          ...(to === 'withdrawn' ? { withdrawnAt: new Date(), excludedFromStats: true } : {}),
          ...opts.data,
          status: to,
        },
      })
      if (moved.count !== 1)
        throw new RecipientTransitionError('The supplier’s status changed meanwhile; try again.')
    }
  )
  // The RFQs tab (board 137) refreshes on this record key.
  await bumpCounters([rfqsLiveKey(r.rfq.enquiry.ref)], 1, tx)
  return { from }
}

/** The live key the RFQs tab of an enquiry follows (`record:ENQ-….rfqs`). */
export function rfqsLiveKey(enquiryRef: string): `record:${string}` {
  return recordCounterKey(`${enquiryRef}.rfqs`)
}
