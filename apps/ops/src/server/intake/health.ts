import 'server-only'
import { deskHoursBetween, QUIET_INTAKE_DESK_HOURS } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { raiseNotification } from '../notify/raise'
import { resolveNotifications } from '../notify/resolve'
import { sendSystemEmail } from '../mail/system-email'
import { getSettings } from '../settings/get'
import { oldestUnconsumed, readIntakeRoute } from './inbox'

/**
 * Intake health (S19-T03, board 238 "form not reaching Operations"): every five minutes, the oldest unconsumed
 * outbox row against `intake.alerts.silenceMinutes` (10). Over it → ONE open notification `intake_not_reaching`
 * (dedupe key 'intake') to the recipients in Settings, an email to the Owner when `intake.alerts.email` is on,
 * and `ops.intake_monitor` says not_reaching since the oldest row. When the backlog clears (consume or the sweep
 * replayed it), the notification is resolved and the monitor says live. Reads, one notification, one row.
 */
export const INTAKE_DEDUPE = 'intake'

export type HealthState = { state: 'live' | 'not_reaching'; since: Date | null; changed: boolean }

export async function checkIntakeHealth(now = new Date()): Promise<HealthState> {
  const [alerts] = await getSettings(['intake.alerts'] as const)
  const oldest = await oldestUnconsumed()
  const stuck = !!oldest && now.getTime() - oldest.getTime() >= alerts.silenceMinutes * 60_000
  const monitor = await opsDb.intakeMonitor.findUnique({
    where: { id: 1 },
    select: { health: true, since: true },
  })
  const was = monitor?.health === 'not_reaching' ? 'not_reaching' : 'live'

  if (stuck) {
    const minutes = Math.floor((now.getTime() - oldest!.getTime()) / 60_000)
    const audience = await recipients(alerts.recipients)
    await raiseNotification({
      event: 'intake_not_reaching',
      severity: 'critical',
      title: 'Website forms are not reaching Operations',
      body: `The oldest website submission has waited ${minutes} minutes. The website still records and emails every form; Operations will pick them up when this clears.`,
      dedupeKey: INTAKE_DEDUPE,
      actionUrl: '/settings/intake',
      audience,
    })
    if (was !== 'not_reaching') {
      await opsDb.intakeMonitor.updateMany({
        where: { id: 1 },
        data: { health: 'not_reaching', since: oldest, updatedAt: now },
      })
      if (alerts.email) await emailOwner(minutes, oldest!)
    }
    return { state: 'not_reaching', since: oldest, changed: was !== 'not_reaching' }
  }

  if (was === 'not_reaching') {
    await resolveNotifications(INTAKE_DEDUPE, now)
    await opsDb.intakeMonitor.updateMany({
      where: { id: 1 },
      data: { health: 'live', since: null, updatedAt: now },
    })
    return { state: 'live', since: null, changed: true }
  }
  return { state: 'live', since: null, changed: false }
}

async function recipients(roles: readonly ('owner' | 'helper')[]): Promise<'owners' | string[]> {
  if (roles.length === 1 && roles[0] === 'owner') return 'owners'
  const users = await opsDb.user.findMany({
    where: { status: 'active', role: { in: [...roles] } },
    select: { id: true },
  })
  return users.map((u) => u.id)
}

async function emailOwner(minutes: number, since: Date): Promise<void> {
  const owners = await opsDb.user.findMany({
    where: { status: 'active', role: 'owner' },
    select: { email: true },
  })
  const text = `Website submissions have stopped reaching Operations: the oldest has waited ${minutes} minutes. The website still records and emails every form. Open Settings › Intake for the state.`
  for (const o of owners)
    if (o.email)
      await sendSystemEmail({
        kind: 'other',
        to: o.email,
        subject: 'Website forms are not reaching Operations',
        text,
        html: `<p>${text}</p>`,
        idempotencyKey: `intake-not-reaching:${since.toISOString()}:${o.email}`,
      })
}

/**
 * S21-T04 (board 238): once intake goes to Operations, a quiet website is worth a look. No website submission for
 * 26 hours on desk days raises one notification (resolved when the next one arrives). Not checked on other routes.
 */
export const QUIET_DEDUPE = 'intake:quiet'

export async function checkQuietIntake(
  now = new Date()
): Promise<{ quiet: boolean; hours: number | null }> {
  if ((await readIntakeRoute()) !== 'ops') return { quiet: false, hours: null }
  const last = await opsDb.websiteSubmission.findFirst({
    where: { isTest: false },
    orderBy: { receivedAt: 'desc' },
    select: { receivedAt: true },
  })
  if (!last) return { quiet: false, hours: null }
  const hours = deskHoursBetween(last.receivedAt, now)
  if (hours < QUIET_INTAKE_DESK_HOURS) {
    await resolveNotifications(QUIET_DEDUPE, now)
    return { quiet: false, hours }
  }
  await raiseNotification({
    event: 'intake_not_reaching',
    severity: 'warning',
    title: `No website submissions for ${QUIET_INTAKE_DESK_HOURS} hours`,
    body: 'The website has sent nothing to Operations for over a desk day. Send a test submission from Settings › Intake to check the path.',
    dedupeKey: QUIET_DEDUPE,
    actionUrl: '/settings/intake',
  })
  return { quiet: true, hours }
}
