import 'server-only'
import { opsDb } from '@indus/ops-db'
import { RESOLVERS, resolverFor, type NotifyDb, type Resolver } from './resolvers'

/**
 * Resolving notifications (S04-T08; S30-T01 adds the reason). A notification is resolved for every user at once:
 * the thing it reported has been dealt with, whoever dealt with it. The bell's count is read from the open rows
 * themselves (one indexed count per poll), so closing a row is all a call site has to do.
 */

/** Resolve every open notification with this key; the reason defaults to its family's (resolvers.ts). */
export async function resolveByKey(
  dedupeKey: string,
  reason?: string,
  db: NotifyDb = opsDb,
  now = new Date()
): Promise<number> {
  const { count } = await db.notification.updateMany({
    where: { dedupeKey, resolvedAt: null },
    data: {
      resolvedAt: now,
      resolvedReason: reason ?? resolverFor(dedupeKey)?.resolver.reason ?? 'resolved',
    },
  })
  return count
}

/** Resolve every open notification with this key (the thing it reported has been dealt with). */
export function resolveNotifications(dedupeKey: string, now = new Date()): Promise<number> {
  return resolveByKey(dedupeKey, undefined, opsDb, now)
}

/** Resolve every open notification whose key starts with this prefix (e.g. a day-stamped limit notice). */
export async function resolveNotificationsWithPrefix(
  prefix: string,
  now = new Date(),
  reason?: string,
  db: NotifyDb = opsDb
): Promise<number> {
  const { count } = await db.notification.updateMany({
    where: { dedupeKey: { startsWith: prefix }, resolvedAt: null },
    data: {
      resolvedAt: now,
      resolvedReason: reason ?? resolverFor(prefix)?.resolver.reason ?? 'resolved',
    },
  })
  return count
}

/** A person dismissed it from the row menu: theirs only, recorded as 'dismissed'. */
export async function dismissNotification(
  userId: string,
  id: string,
  now = new Date()
): Promise<boolean> {
  const { count } = await opsDb.notification.updateMany({
    where: { id, userId, resolvedAt: null },
    data: { resolvedAt: now, resolvedReason: 'dismissed', readAt: now },
  })
  return count === 1
}

const SWEEP_KEYS = 500

/** Only keys in a family with a predicate; a key only a person resolves never reaches the sweep's window. */
const FAMILY_FILTER = (Object.values(RESOLVERS) as Resolver[]).map((r) =>
  r.exact ? { dedupeKey: r.prefix } : { dedupeKey: { startsWith: r.prefix } }
)

/**
 * The sweep (`ops.notify.resolve.sweep`): distinct keys of open notifications older than 30 minutes in a family
 * with a predicate, newest first, at most `limit` a run; each key asked once (a primary-key read), and every
 * user's row with a done key closed with reason 'sweep'. Keys only a person resolves are never touched.
 */
export async function sweepResolved(
  now = new Date(),
  limit = SWEEP_KEYS
): Promise<{ checked: number; resolved: number }> {
  const rows = await opsDb.notification.findMany({
    where: {
      resolvedAt: null,
      createdAt: { lt: new Date(now.getTime() - 30 * 60_000) },
      OR: FAMILY_FILTER,
    },
    distinct: ['dedupeKey'],
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: { dedupeKey: true },
  })
  let resolved = 0
  for (const { dedupeKey } of rows) {
    const hit = resolverFor(dedupeKey)
    if (hit && (await hit.resolver.isResolved(opsDb, hit.subject, now)))
      resolved += await resolveByKey(dedupeKey, 'sweep', opsDb, now)
  }
  return { checked: rows.length, resolved }
}
