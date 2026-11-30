import 'server-only'
import type { Prisma } from '@indus/ops-db'
import { writeTracked } from '../assistant/write-tracked'

/**
 * Once the relay email has left (S14-T06, #14): each supplier question becomes a client question in the client's
 * words (so S09's answer matching reads the client's reply against it), linked back, and is marked relayed. The
 * suppliers' reply-by stays paused. Inside the transaction that marks the action done; tracked.
 */
export async function markRelayed(
  tx: Prisma.TransactionClient,
  input: {
    enquiryId: string
    actionId: string
    rows: ReadonlyArray<{ id: string; clientWording: string }>
    sentAt: Date
    outboundId: string | null
    actor: { kind: 'user'; id: string } | { kind: 'assistant' }
  }
): Promise<number> {
  let n = 0
  for (const r of input.rows) {
    const q = await tx.supplierQuestion.findUnique({
      where: { id: r.id },
      select: { id: true, status: true, lineId: true },
    })
    if (!q || q.status !== 'received') continue
    await writeTracked(
      tx,
      {
        actor: input.actor,
        actionId: input.actionId,
        enquiryId: input.enquiryId,
        subjectType: 'enquiry',
        subjectId: input.enquiryId,
        changes: [
          {
            field: 'supplierQuestion.status',
            before: 'received',
            after: 'relayed',
            kind: 'status',
          },
        ],
        note: 'Supplier question relayed to the client, names removed',
      },
      async (t) => {
        const c = await t.clientQuestion.create({
          data: {
            enquiryId: input.enquiryId,
            lineId: q.lineId,
            question: r.clientWording,
            status: 'sent',
            sentAt: input.sentAt,
            outboundId: input.outboundId,
          },
          select: { id: true },
        })
        await t.supplierQuestion.update({
          where: { id: q.id },
          data: { status: 'relayed', clientQuestionId: c.id, relayActionId: input.actionId },
        })
      }
    )
    n += 1
  }
  return n
}
