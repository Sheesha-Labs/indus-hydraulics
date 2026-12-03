import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import { setActor, writeTracked } from '../assistant/write-tracked'

/**
 * Pause follow-up on a quotation (S22-T01; board 67 "Pause reminders until <date>"). Sets remindersPausedUntil and
 * cancels the #21 and #22 cards still waiting on it, with the reason "paused". Null resumes.
 */
export const FOLLOW_UP_KEYS = ['follow_up_reminders', 'follow_up_emails'] as const

export async function pauseFollowUpReminders(
  tx: Prisma.TransactionClient,
  i: { quotationId: string; until: Date | null; actor: { id: string } }
): Promise<{ cancelled: number }> {
  await setActor(tx, { kind: 'user', id: i.actor.id })
  const q = await tx.quotation.findUniqueOrThrow({
    where: { id: i.quotationId },
    select: { remindersPausedUntil: true, enquiryId: true, number: true },
  })
  await writeTracked(
    tx,
    {
      actor: { kind: 'user', id: i.actor.id },
      enquiryId: q.enquiryId,
      subjectType: 'quotation',
      subjectId: i.quotationId,
      changes: [
        {
          field: 'remindersPausedUntil',
          before: q.remindersPausedUntil?.toISOString().slice(0, 10) ?? null,
          after: i.until?.toISOString().slice(0, 10) ?? null,
          kind: 'decision',
        },
      ],
      note: i.until
        ? `Follow-up on ${q.number ?? 'the quotation'} paused until ${i.until.toISOString().slice(0, 10)}`
        : 'Follow-up resumed',
    },
    (t) =>
      t.quotation.update({ where: { id: i.quotationId }, data: { remindersPausedUntil: i.until } })
  )
  if (!i.until) return { cancelled: 0 }
  const r = await tx.assistantAction.updateMany({
    where: {
      actionKey: { in: [...FOLLOW_UP_KEYS] },
      subjectType: 'quotation',
      subjectId: i.quotationId,
      state: { in: ['proposed', 'later'] },
    },
    data: { state: 'cancelled', staleReason: 'paused', staleAt: new Date() },
  })
  return { cancelled: r.count }
}

/** Every follow-up card on a quotation that was won, lost or superseded is cancelled (S22-T04/T05). */
export async function stopFollowUps(
  tx: Prisma.TransactionClient,
  quotationId: string,
  reason: string
): Promise<void> {
  await tx.assistantAction.updateMany({
    where: {
      actionKey: { in: [...FOLLOW_UP_KEYS] },
      subjectType: 'quotation',
      subjectId: quotationId,
      state: { in: ['proposed', 'later'] },
    },
    data: { state: 'cancelled', staleReason: reason.slice(0, 300), staleAt: new Date() },
  })
  await tx.task.updateMany({
    where: { kind: 'follow_up', subjectType: 'quotation', subjectId: quotationId, status: 'open' },
    data: { status: 'cancelled' },
  })
}
