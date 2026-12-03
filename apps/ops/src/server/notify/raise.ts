import 'server-only'
import * as Sentry from '@sentry/nextjs'
import {
  channelsFor,
  DONE_BY_ASSISTANT,
  type ActionLabel,
  type DeliveryChannelName,
} from '@indus/ops-core'
import { opsDb, Prisma, type $Enums } from '@indus/ops-db'
import { emitEvents } from '../../inngest/emit-batch'
import { env } from '../../lib/env'
import { isLockedEvent } from './locked-events'

/** One per delivered row (created or bumped); `ops.notify.dispatch` routes it to push, email or a hold. */
export const NOTIFICATION_CREATED = 'ops/notification.created' as const

/**
 * Raise an in-app notification (S04-T06 for the send queue; S04-T08 adds resolve and the locked events).
 *
 * One OPEN notification per (user, dedupeKey): the partial unique index `notification_open_dedupe_key` makes a
 * repeat a no-op until the first is resolved. Recipients: every active Owner (default), everyone active
 * (`'all'`), or the listed user ids (inactive ones skipped). A person who switched the event off gets nothing,
 * except for the locked events (locked-events.ts). Never throws: a notification that cannot be written is
 * logged, and the work that raised it carries on.
 *
 * S30-T01: a repeat with new words while the first is still open BUMPS it (title, body and time refreshed,
 * unread again); a repeat with the same words changes nothing; each row carries its one action (`actionLabel`, board 180) and `urgent`. A row for
 * something the Assistant already finished is created resolved (`doneByAssistant`), so it lands in "Done for
 * you" and never counts on the bell. Keys come from the registry (resolvers.ts `notifyKey`) where one exists.
 */
export type RaiseInput = {
  event: $Enums.NotificationEvent
  severity?: $Enums.NotificationSeverity
  title: string
  body?: string
  dedupeKey: string
  actionUrl?: string
  subjectType?: $Enums.RecordType
  subjectId?: string
  enquiryId?: string
  audience?: 'owners' | 'all' | readonly string[]
  /** Board 180's one action; defaults by event (ops-core `actionLabelOf`). */
  actionLabel?: ActionLabel
  urgent?: boolean
  /** The Assistant completed it: the row is created resolved, for "Done for you". */
  doneByAssistant?: boolean
}

export async function raiseNotification(
  input: RaiseInput
): Promise<{ created: number; bumped: number }> {
  try {
    const audience = input.audience ?? 'owners'
    const users = await opsDb.user.findMany({
      where: {
        status: 'active',
        ...(audience === 'all'
          ? {}
          : audience === 'owners'
            ? { role: 'owner' as const }
            : { id: { in: [...audience] } }),
      },
      select: { id: true },
    })
    // S30-T03: each person's channels for the event (their saved set or the drawn default). Off mutes them,
    // except for the locked events; the row records the channels so the bell and the brief can follow them.
    const saved = new Map(
      (
        await opsDb.notificationPreference.findMany({
          where: { event: input.event, userId: { in: users.map((u) => u.id) } },
          select: { userId: true, channels: true },
        })
      ).map((p) => [p.userId, p.channels as DeliveryChannelName[]])
    )
    const channelsOf = (userId: string): DeliveryChannelName[] =>
      isLockedEvent(input.event)
        ? ['in_app', 'push', 'email', 'brief_only']
        : channelsFor(input.event, saved.get(userId) ?? null)
    const muted = new Set(users.map((u) => u.id).filter((id) => channelsOf(id).join() === 'off'))
    // Set-based (S05-T08): one read of who already has it open, one insert for the rest. ON CONFLICT DO
    // NOTHING (skipDuplicates) covers a concurrent raise winning the partial unique index.
    const targets = users.map((u) => u.id).filter((id) => !muted.has(id))
    if (targets.length === 0) return { created: 0, bumped: 0 }
    const openRows = await opsDb.notification.findMany({
      where: { userId: { in: targets }, dedupeKey: input.dedupeKey, resolvedAt: null },
      select: { userId: true, title: true, body: true },
    })
    const open = new Set(openRows.map((n) => n.userId))
    // A repeat with the same words (a health check every few minutes) changes nothing; new words bump it.
    const changed = openRows
      .filter((n) => n.title !== input.title || (n.body ?? null) !== (input.body ?? null))
      .map((n) => n.userId)
    const bumpedRows = input.doneByAssistant ? [] : await bump(input, changed)
    const bumped = bumpedRows.length
    const rows = targets
      .filter((id) => input.doneByAssistant || !open.has(id))
      .map((userId) => ({
        userId,
        event: input.event,
        severity: input.severity ?? ('warning' as const),
        title: input.title,
        body: input.body ?? null,
        dedupeKey: input.dedupeKey,
        actionUrl: input.actionUrl ?? null,
        subjectType: input.subjectType ?? null,
        subjectId: input.subjectId ?? null,
        enquiryId: input.enquiryId ?? null,
        channels: channelsOf(userId),
        actionLabel: input.actionLabel ?? null,
        urgent: input.urgent ?? false,
        ...(input.doneByAssistant
          ? { resolvedAt: new Date(), resolvedReason: DONE_BY_ASSISTANT, readAt: new Date() }
          : {}),
      }))
    if (rows.length === 0) {
      await dispatch(bumpedRows)
      return { created: 0, bumped }
    }
    let created = 0
    const delivered: Array<{ id: string; userId: string }> = []
    try {
      const made = await opsDb.notification.createManyAndReturn({
        data: rows,
        skipDuplicates: true,
        select: { id: true, userId: true },
      })
      created = made.length
      delivered.push(...made)
    } catch (error) {
      // P2003: a user was removed between the read and the write. Fall back to one row at a time, so
      // everyone else still gets it.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003'))
        throw error
      for (const row of rows) {
        try {
          delivered.push(
            await opsDb.notification.create({ data: row, select: { id: true, userId: true } })
          )
          created += 1
        } catch (e) {
          if (!(
            e instanceof Prisma.PrismaClientKnownRequestError &&
            (e.code === 'P2002' || e.code === 'P2003')
          ))
            throw e
        }
      }
    }
    if (!input.doneByAssistant) await dispatch([...delivered, ...bumpedRows])
    return { created, bumped }
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: 'notify' },
      extra: { dedupeKey: input.dedupeKey },
    })
    return { created: 0, bumped: 0 }
  }
}

/** A repeat of an open notification with new words: refreshed in place and unread again. */
async function bump(
  input: RaiseInput,
  userIds: string[]
): Promise<Array<{ id: string; userId: string }>> {
  if (userIds.length === 0) return []
  const where = { userId: { in: userIds }, dedupeKey: input.dedupeKey, resolvedAt: null }
  const rows = await opsDb.notification.findMany({ where, select: { id: true, userId: true } })
  await opsDb.notification.updateMany({
    where: { id: { in: rows.map((r) => r.id) } },
    data: {
      title: input.title,
      body: input.body ?? null,
      createdAt: new Date(),
      readAt: null,
      ...(input.actionUrl ? { actionUrl: input.actionUrl } : {}),
      ...(input.severity ? { severity: input.severity } : {}),
      ...(input.urgent !== undefined ? { urgent: input.urgent } : {}),
    },
  })
  return rows
}

/** Hand each delivered row to the dispatcher. A failure to enqueue leaves the row in the bell; never throws. */
async function dispatch(rows: ReadonlyArray<{ id: string; userId: string }>): Promise<void> {
  if (rows.length === 0) return
  // Nothing can be queued without an event key outside the dev server (tests, scripts): the bell has the row.
  const e = env()
  if (!e.INNGEST_EVENT_KEY && !e.INNGEST_DEV) return
  const at = Date.now()
  try {
    await emitEvents(
      rows.map((r) => ({
        name: NOTIFICATION_CREATED,
        id: `notif:${r.id}:${at}`,
        data: { notificationId: r.id, userId: r.userId },
      }))
    )
  } catch (error) {
    Sentry.captureException(error, { tags: { area: 'notify', step: 'dispatch' } })
  }
}
