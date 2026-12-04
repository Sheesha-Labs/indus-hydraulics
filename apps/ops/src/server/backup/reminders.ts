import 'server-only'
import { localDateKey, nextWorkingDay, wallTime, type WeekendTable } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { holidaysFor } from '../mail-send/slot'
import { getSetting, getSettings } from '../settings/get'
import { upsertGeneratedTask } from '../tasks/generate'
import { drillDue, dumpReminderDue } from './plan'

/**
 * S37-T04 · the two backup reminders, as Today tasks for the Helper (the Owner when there is none): the monthly
 * database dump on the month's first UAE working day, and a restore drill when the last is older than
 * backup.policy.restoreDrillIntervalDays. One task per period (the source key), never an email.
 */
const RUNBOOK = 'apps/ops/docs/backup-and-restore.md'

async function assignee(): Promise<string | null> {
  const u =
    (await opsDb.user.findFirst({
      where: { role: 'helper', status: 'active' },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    })) ??
    (await opsDb.user.findFirst({
      where: { role: 'owner', status: 'active' },
      select: { id: true },
    }))
  return u?.id ?? null
}

export async function firstWorkingDayKey(now: Date): Promise<string> {
  const w = wallTime(now, 'Asia/Dubai')
  const [holidays, weekends] = await Promise.all([
    holidaysFor(['AE'], new Date(Date.UTC(w.year, w.month - 1, 1)), 2),
    getSetting('calendar.country_weekends'),
  ])
  const d = nextWorkingDay(
    { year: w.year, month: w.month, day: 1 },
    'AE',
    holidays,
    weekends as WeekendTable
  )
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
}

export async function runBackupReminders(
  now = new Date()
): Promise<{ dump: boolean; drill: boolean }> {
  const today = localDateKey(now, 'Asia/Dubai')
  const [policy] = await getSettings(['backup.policy'] as const)
  const who = await assignee()
  let dump = false
  let drill = false
  if (dumpReminderDue(today, await firstWorkingDayKey(now))) {
    await opsDb.$transaction((tx) =>
      upsertGeneratedTask(tx, {
        sourceKey: `backup:dump:${today.slice(0, 7)}`,
        title: 'Monthly ops database dump',
        kind: 'general',
        dueAt: now,
        assigneeId: who,
        notes: `Run scripts/ops-backup/monthly-dump.sh (runbook: ${RUNBOOK}).`,
      })
    )
    dump = true
  }
  const last = await opsDb.backupRun.findFirst({
    where: { kind: 'restore_drill', status: 'succeeded' },
    orderBy: { startedAt: 'desc' },
    select: { startedAt: true },
  })
  if (drillDue(last?.startedAt ?? null, now, policy.restoreDrillIntervalDays)) {
    await opsDb.$transaction((tx) =>
      upsertGeneratedTask(tx, {
        sourceKey: `backup:drill:${last ? last.startedAt.toISOString().slice(0, 10) : 'first'}`,
        title: 'Quarterly restore drill',
        kind: 'general',
        dueAt: now,
        assigneeId: who,
        notes: `Run scripts/ops-backup/restore-drill.sh with the latest dump (runbook: ${RUNBOOK}).`,
      })
    )
    drill = true
  }
  return { dump, drill }
}
