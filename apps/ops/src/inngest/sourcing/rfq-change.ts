import { opsDb } from '@indus/ops-db'
import type { LineChange } from '@indus/ops-core'
import { requestAction } from '../../server/assistant/request'
import { LINES_CHANGED } from '../../server/enquiry/lines'
import { draftRfqChange, recordRfqChanges } from '../../server/sourcing/rfq-change'
import { prepareWithdrawal } from '../../server/sourcing/withdraw'
import { defineOpsFunction } from '../define'

/**
 * ops.rfq.change (S14-T03, board 139): an enquiry's lines changed after RFQs went out. Record the change per touched
 * RFQ (lines as sent, stale quote lines), draft and check one update per affected supplier, then request one
 * rfq_change_followup card per change (idempotency on the change id). An RFQ left with no line asks withdraw_rfq
 * instead (S14-T04). House lane; waits while paused.
 */
export const rfqChange = defineOpsFunction(
  { id: 'ops.rfq.change', lane: 'house', retries: 2, pause: 'wait' },
  { event: LINES_CHANGED },
  async ({ event, step }) => {
    const d = event.data as {
      enquiryId: string
      changes: LineChange[]
      causeType?: string | null
      causeId?: string | null
      version?: string
    }
    const recorded = await step.run('record', () =>
      recordRfqChanges({
        enquiryId: d.enquiryId,
        changes: d.changes,
        causeType: d.causeType ?? null,
        causeId: d.causeId ?? null,
      })
    )
    const mailboxId = await step.run('purchase-mailbox', async () => {
      const m = await opsDb.mailbox.findFirst({
        where: { role: 'supplier', status: 'live' },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      })
      return m?.id ?? null
    })
    for (const c of recorded.changes) {
      await step.run(`draft-${c.changeId}`, () => draftRfqChange(c.changeId))
      await step.run(`request-${c.changeId}`, () =>
        requestAction({
          actionKey: 'rfq_change_followup',
          subjectType: 'supplier_rfq',
          subjectId: c.rfqId,
          enquiryId: d.enquiryId,
          trigger: 'enquiry.lines.changed',
          origin: 'live',
          sourceVersion: `change:${c.changeId}`,
          mailboxId,
        })
      )
    }
    for (const rfqId of recorded.withdraw) {
      await step.run(`withdraw-draft-${rfqId}`, () =>
        prepareWithdrawal({
          scope: { rfqId },
          version: d.version ?? 'x',
          reasonSentence: 'Our client no longer needs these items.',
        })
      )
      await step.run(`withdraw-${rfqId}`, () =>
        requestAction({
          actionKey: 'withdraw_rfq',
          subjectType: 'supplier_rfq',
          subjectId: rfqId,
          enquiryId: d.enquiryId,
          trigger: 'enquiry.lines.changed',
          origin: 'live',
          sourceVersion: `dropped:${d.version ?? 'x'}`,
          mailboxId,
        })
      )
    }
    return {
      changes: recorded.changes.length,
      withdraw: recorded.withdraw.length,
      untouched: recorded.untouched.length,
    }
  }
)
