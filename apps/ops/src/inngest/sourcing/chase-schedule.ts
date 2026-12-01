import { opsDb } from '@indus/ops-db'
import { dateKey, wallTime } from '@indus/ops-core'
import { requestAction } from '../../server/assistant/request'
import { applyOutOfOffice, draftChasers, planChasers } from '../../server/sourcing/chasers'
import { rfqsAllRegretted } from '../../server/sourcing/rfq-states'
import {
  CLOSED_REASON,
  closedEnquiriesToWithdraw,
  prepareWithdrawal,
} from '../../server/sourcing/withdraw'
import { holidaysFor } from '../../server/mail-send/slot'
import { defineOpsFunction } from '../define'

/**
 * ops.chase.schedule (S14-T01, ADR-10, 10-architecture §4.8): chasers for RFQs nobody answered.
 *
 *   cron 09:00 Dubai, Monday–Friday (a UAE public holiday is skipped): plan every sent recipient
 *   ops/rfq.recipient.changed   re-plan one RFQ (a chaser left, an answer was shared, a question paused it)
 *   ops/contact.out_of_office   an auto-reply (S05 ooo_facts): recipients on that contact wait and their reply-by
 *                               moves past the return; then re-plan
 *
 * For each (rfq, chaser n) that is due: write and check the drafts, then request chase_suppliers with sourceVersion
 * "n<k>" — the idempotency key makes a second run the same day return the same card. After the last chaser, the
 * escalation card (one per recipient). House lane, one at a time; skipped while paused (the next run catches up).
 */
export const chaseSchedule = defineOpsFunction(
  { id: 'ops.chase.schedule', lane: 'house', retries: 2, pause: 'skip' },
  [
    { cron: 'TZ=Asia/Dubai 0 9 * * 1-5' },
    { event: 'ops/rfq.recipient.changed' },
    { event: 'ops/contact.out_of_office' },
  ],
  async ({ event, step }) => {
    const data = (event?.data ?? {}) as {
      rfqId?: string
      contactId?: string
      until?: string
      messageId?: string
    }
    const isCron = !event?.name || event.name === 'inngest/scheduled.timer'

    if (isCron) {
      const holiday = await step.run('uae-holiday', async () => {
        const now = new Date()
        const today = dateKey(wallTime(now, 'Asia/Dubai'))
        const rows = await holidaysFor(['AE'], now, 1)
        return rows.some(
          (h) => h.date === today && (h.kind === 'public_holiday' || h.kind === 'closure')
        )
      })
      if (holiday) return { skipped: 'uae_holiday' }
    }

    if (event?.name === 'ops/contact.out_of_office' && data.contactId && data.until) {
      await step.run('out-of-office', () =>
        applyOutOfOffice({
          contactId: data.contactId!,
          until: data.until!,
          messageId: data.messageId ?? null,
        })
      )
    }

    const plan = await step.run('plan', () =>
      planChasers(new Date(), data.rfqId ? { rfqId: data.rfqId } : {})
    )
    const mailboxId = await step.run('purchase-mailbox', async () => {
      const m = await opsDb.mailbox.findFirst({
        where: { role: 'supplier', status: 'live' },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      })
      return m?.id ?? null
    })

    for (const g of plan.groups) {
      const drafts = await step.run(`draft-${g.rfqId}-${g.n}`, () =>
        draftChasers(g.rfqId, g.n, g.recipientIds)
      )
      if (!drafts.some((d) => d.outboundId)) continue
      await step.run(`request-${g.rfqId}-${g.n}`, async () => {
        const rfq = await opsDb.supplierRfq.findUniqueOrThrow({
          where: { id: g.rfqId },
          select: { enquiryId: true },
        })
        return requestAction({
          actionKey: 'chase_suppliers',
          subjectType: 'supplier_rfq',
          subjectId: g.rfqId,
          enquiryId: rfq.enquiryId,
          trigger: isCron ? 'cron' : 'rfq.recipient.changed',
          origin: 'live',
          sourceVersion: `n${g.n}`,
          mailboxId,
        })
      })
    }
    for (const recipientId of plan.escalations)
      await step.run(`escalate-${recipientId}`, async () => {
        const r = await opsDb.supplierRfqRecipient.findUniqueOrThrow({
          where: { id: recipientId },
          select: { rfq: { select: { enquiryId: true } } },
        })
        return requestAction({
          actionKey: 'chase_suppliers',
          subjectType: 'supplier_rfq_recipient',
          subjectId: recipientId,
          enquiryId: r.rfq.enquiryId,
          trigger: 'chaser.max',
          origin: 'live',
          sourceVersion: 'escalate',
          mailboxId,
        })
      })
    // S14-T04: enquiries that closed with RFQs still open get one withdrawal card each (drafts first, then the card);
    // an RFQ every supplier regretted asks supplier research (#11) once. The cron run only.
    let closed = 0
    let regretted = 0
    if (isCron) {
      const toWithdraw = await step.run('closed-enquiries', () => closedEnquiriesToWithdraw())
      for (const e of toWithdraw) {
        await step.run(`withdraw-draft-${e.enquiryId}`, () =>
          prepareWithdrawal({
            scope: { enquiryId: e.enquiryId },
            version: e.version,
            reasonSentence: CLOSED_REASON[e.stage] ?? CLOSED_REASON.closed!,
          })
        )
        await step.run(`withdraw-${e.enquiryId}`, () =>
          requestAction({
            actionKey: 'withdraw_rfq',
            subjectType: 'enquiry',
            subjectId: e.enquiryId,
            enquiryId: e.enquiryId,
            trigger: 'enquiry.closed',
            origin: 'live',
            sourceVersion: `closed:${e.version}`,
            mailboxId,
          })
        )
        closed += 1
      }
      const empty = await step.run('all-regretted', () => rfqsAllRegretted())
      for (const r of empty)
        await step
          .run(`research-${r.rfqId}`, () =>
            requestAction({
              actionKey: 'research_suppliers',
              subjectType: 'enquiry',
              subjectId: r.enquiryId,
              enquiryId: r.enquiryId,
              trigger: 'rfq.all_regretted',
              origin: 'live',
              sourceVersion: `regretted:${r.rfqId}`,
            })
          )
          .then(() => (regretted += 1))
    }
    return {
      closed,
      regretted,
      groups: plan.groups.length,
      escalations: plan.escalations.length,
      noReply: plan.movedToNoReply,
      back: plan.backFromLeave,
    }
  }
)
