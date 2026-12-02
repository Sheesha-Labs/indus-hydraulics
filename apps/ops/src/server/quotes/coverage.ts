import 'server-only'
import { opsDb } from '@indus/ops-db'
import { SafeError } from '../../lib/safe-message'
import { TX_OPTIONS } from '../../lib/tx-options'
import { bumpCounters, recordCounterKey } from '../assistant/live-counter'
import { setActor, writeTracked } from '../assistant/write-tracked'

/**
 * Board 151 "Accept (market moved)" (S16-T03): every quote is above the landed cost when we last won the part, and
 * a person accepts the new level. Recorded on the line with who, when and why so S17's price guard does not flag
 * the jump again for this line.
 */
export async function acceptMarketLevel(
  input: { enquiryLineId: string; reason: string },
  who: { id: string }
): Promise<{ enquiryRef: string }> {
  const reason = input.reason.trim()
  if (reason.length < 3) throw new SafeError('Say why, in a few words.')
  const l = await opsDb.enquiryLine.findUnique({
    where: { id: input.enquiryLineId },
    select: { enquiryId: true, marketAcceptedReason: true, enquiry: { select: { ref: true } } },
  })
  if (!l) throw new SafeError('That line is not here.')
  await opsDb.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: who.id })
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: who.id },
        enquiryId: l.enquiryId,
        subjectType: 'enquiry_line',
        subjectId: input.enquiryLineId,
        changes: [
          {
            field: 'marketAccepted',
            before: l.marketAcceptedReason,
            after: reason,
            kind: 'decision',
          },
        ],
        note: `Accepted the new market level: ${reason}`,
      },
      (t) =>
        t.enquiryLine.update({
          where: { id: input.enquiryLineId },
          data: {
            marketAcceptedAt: new Date(),
            marketAcceptedById: who.id,
            marketAcceptedReason: reason,
          },
        })
    )
    await bumpCounters([recordCounterKey(l.enquiry.ref)], 1, tx)
  }, TX_OPTIONS)
  return { enquiryRef: l.enquiry.ref }
}
