import { dateKey, wallTime } from '@indus/ops-core'
import { requestAction } from '../../server/assistant/request'
import { dueToday, followUpPlans, FOLLOW_UP_ACTION } from '../../server/followup/schedule'
import { holidaysFor } from '../../server/mail-send/slot'
import { defineOpsFunction } from '../define'

/**
 * ops.follow_up.tick (S22-T01, assistant-actions rows 21–22): 08:30 Dubai, Monday to Friday (a UAE holiday is
 * skipped). Every sent quotation of Operations that is not paused, decided or superseded is planned on its cadence;
 * each touch due today becomes #21 (a reminder to a person) or #22 (a follow-up email drafted for approval), with the
 * sourceVersion "<anchor>:<step>": a second run returns the same action. House lane, one at a time.
 */
export const followUpTick = defineOpsFunction(
  { id: 'ops.follow_up.tick', lane: 'house', retries: 2, pause: 'skip' },
  { cron: 'TZ=Asia/Dubai 30 8 * * 1-5' },
  async ({ step }) => {
    const holiday = await step.run('uae-holiday', async () => {
      const now = new Date()
      const today = dateKey(wallTime(now, 'Asia/Dubai'))
      const rows = await holidaysFor(['AE'], now, 1)
      return rows.some(
        (h) => h.date === today && (h.kind === 'public_holiday' || h.kind === 'closure')
      )
    })
    if (holiday) return { skipped: 'uae_holiday' }
    const due = await step.run('plan', async () =>
      dueToday(await followUpPlans()).map((d) => ({
        quotationId: d.quotationId,
        enquiryId: d.enquiryId,
        kind: d.touch.kind,
        version: `${d.touch.anchor}:${d.touch.step}`,
      }))
    )
    let requested = 0
    for (const d of due) {
      await step.run(`request-${d.quotationId}-${d.version}`, () =>
        requestAction({
          actionKey:
            d.kind === 'email_to_client'
              ? FOLLOW_UP_ACTION.email_to_client
              : FOLLOW_UP_ACTION.reminder_to_user,
          subjectType: 'quotation',
          subjectId: d.quotationId,
          enquiryId: d.enquiryId,
          trigger: 'cron',
          origin: 'live',
          sourceVersion: d.version,
        })
      )
      requested += 1
    }
    return { due: due.length, requested }
  }
)
