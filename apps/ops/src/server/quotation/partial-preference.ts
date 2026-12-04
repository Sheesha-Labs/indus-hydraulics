import 'server-only'
import { opsDb } from '@indus/ops-db'
import { TX_OPTIONS } from '../../lib/tx-options'
import { setActor, writeTracked } from '../assistant/write-tracked'

/** Board 158's preference, kept on the client: how lines to follow are sent (supplementary by default, P13). */
export async function setPartialPreference(
  by: { id: string },
  clientId: string,
  preference: 'supplementary' | 'revision' | 'ask_each_time'
): Promise<void> {
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: by.id })
    const before = await tx.clientProfile.findUnique({
      where: { companyId: clientId },
      select: { partialFollowUp: true },
    })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: by.id },
        subjectType: 'company',
        subjectId: clientId,
        changes: [
          {
            field: 'partialFollowUp',
            before: before?.partialFollowUp ?? null,
            after: preference,
            kind: 'decision',
          },
        ],
      },
      (t) =>
        t.clientProfile.upsert({
          where: { companyId: clientId },
          update: { partialFollowUp: preference },
          create: { companyId: clientId, partialFollowUp: preference },
        })
    )
  }, TX_OPTIONS)
}
