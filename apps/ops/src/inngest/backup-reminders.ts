import { isBriefDay } from '../server/notify/brief-day'
import { runBackupReminders } from '../server/backup/reminders'
import { runSignoffReview } from '../server/settings/signoff-review'
import { defineOpsFunction } from './define'

/**
 * ops.backup.reminders (S37-T04): daily 09:00 GST on UAE working days. The month's first working day puts
 * "Monthly ops database dump" on the Helper's Today; a restore drill older than the policy interval puts
 * "Quarterly restore drill" there. One task per period; never emails anyone. (One function for the plan's dump and
 * drill reminders: they share the schedule and the assignee.) S37-T06: also puts a task on the Owner's Today for
 * each carried sign-off whose review date has come.
 */
export const backupReminders = defineOpsFunction(
  {
    id: 'ops.backup.reminders',
    lane: 'house',
    perKey: { key: '"backup-reminders"', limit: 1 },
    retries: 2,
    pause: 'exempt',
  },
  [{ cron: 'TZ=Asia/Dubai 0 9 * * *' }],
  async ({ step }) => {
    if (!(await step.run('working-day', () => isBriefDay())))
      return { skipped: 'not a working day' }
    const backup = await step.run('remind', () => runBackupReminders())
    // S37-T06: carried sign-offs whose review date has come (one task each for the Owner).
    const signoffReviews = await step.run('signoff-review', () => runSignoffReview())
    return { ...backup, signoffReviews }
  }
)
