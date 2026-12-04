import 'server-only'
import { opsDb } from '@indus/ops-db'
import { upsertGeneratedTask } from '../tasks/generate'
import { listCarriedAll } from './signoff-any'

/**
 * S37-T06: a carried sign-off whose review date has come puts one task on the Owner's Today ("Review the carried
 * default …"), once per row and review date (the source key). Runs daily with the backup reminders.
 */
export async function runSignoffReview(
  today = new Date().toISOString().slice(0, 10)
): Promise<number> {
  const due = (await listCarriedAll()).filter((r) => r.reviewOn && r.reviewOn <= today)
  if (!due.length) return 0
  const owner = await opsDb.user.findFirst({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  let n = 0
  for (const r of due) {
    await opsDb.$transaction((tx) =>
      upsertGeneratedTask(tx, {
        sourceKey: `signoff:review:${r.sourceTable}:${r.rowKey}:${r.reviewOn}`,
        title: `Review the carried default: ${r.label}`,
        kind: 'general',
        dueAt: new Date(),
        assigneeId: owner?.id ?? null,
        notes: `${r.area}. Carried${r.note ? `: ${r.note}` : ''}. Confirm it or change it where it lives (${r.href}).`,
      })
    )
    n += 1
  }
  return n
}
