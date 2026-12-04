import { opsDb } from '@indus/ops-db'
import { requestAction } from '../../server/assistant/request'
import { draftRfqChange } from '../../server/sourcing/rfq-change'
import { TENDER_DATES_CHANGED, TENDER_FLAGGED } from '../../server/tenders/plan'
import { tendersToWatch, watchTender } from '../../server/tenders/watch'
import { defineOpsFunction } from '../define'

/**
 * ops.tender.plan.watch (S32-T01, board 172): hourly, and when a tender is flagged or its dates change. Each
 * tender being prepared gets its plan recomputed (the plan is date maths, so it runs while the Assistant is
 * paused; the tender_plan log row waits for it); a step late for the first time notifies the enquiry's owner
 * once; a closing time passed without a submission marks the tender missed. A dates change that moved the
 * suppliers' reply-by drafts one update per RFQ and asks rfq_change_followup (Draft and ask): nothing is sent
 * from here. (decision) There is no `ops/rfq.recipient.status.changed` event in the codebase; the hourly run
 * picks recipient changes up within the hour.
 */
export const tenderPlanWatch = defineOpsFunction(
  {
    id: 'ops.tender.plan.watch',
    lane: 'house',
    retries: 2,
    pause: 'exempt',
    perKey: { key: '"tender-plan"', limit: 1 },
  },
  [
    { cron: 'TZ=Asia/Dubai 15 * * * *' },
    { event: TENDER_FLAGGED },
    { event: TENDER_DATES_CHANGED },
  ],
  async ({ event, step }) => {
    const d = (event.data ?? {}) as {
      tenderId?: string
      enquiryId?: string
      replyByChanges?: Array<{ rfqId: string; changeId: string }>
    }
    const ids = d.tenderId ? [d.tenderId] : await step.run('list', () => tendersToWatch())
    const out = []
    for (const id of ids) out.push(await step.run(`plan-${id}`, () => watchTender(id)))
    if (d.replyByChanges?.length && d.enquiryId) {
      const mailboxId = await step.run('purchase-mailbox', async () => {
        const m = await opsDb.mailbox.findFirst({
          where: { role: 'supplier', status: 'live' },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        })
        return m?.id ?? null
      })
      for (const c of d.replyByChanges) {
        await step.run(`draft-${c.changeId}`, () => draftRfqChange(c.changeId))
        await step.run(`request-${c.changeId}`, () =>
          requestAction({
            actionKey: 'rfq_change_followup',
            subjectType: 'supplier_rfq',
            subjectId: c.rfqId,
            enquiryId: d.enquiryId!,
            trigger: 'tender.dates.changed',
            origin: 'live',
            sourceVersion: `change:${c.changeId}`,
            mailboxId,
          })
        )
      }
    }
    return { tenders: out.length, late: out.filter((o) => o?.newlyLate.length).length }
  }
)
