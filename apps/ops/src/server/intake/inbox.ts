import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'

/**
 * The ONLY place Ops touches the website outbox (S19-T03, C25, ADR-23), through the view `ops.intake_event_inbox`
 * over `public.ops_intake_event`.
 *
 * Raw SQL, with a documented reason (root CLAUDE.md §5.3): Prisma cannot model an updatable view over another
 * schema's table, and `ops_app` has no right on `public` at all; the view grants SELECT and UPDATE of
 * "consumedAt" / "consumerRef" only. Every statement is a parameterised tagged template.
 */
export interface InboxEvent {
  id: string
  kind: string
  schemaVersion: number
  sourceTable: string
  sourceId: string
  payload: unknown
  createdAt: Date
  consumedAt: Date | null
  consumerRef: string | null
}

type Db = Pick<Prisma.TransactionClient, '$queryRaw'>

export async function readEvent(id: string, db: Db = opsDb): Promise<InboxEvent | null> {
  const rows = await db.$queryRaw<InboxEvent[]>`
    SELECT "id"::text AS "id", "kind", "schemaVersion", "sourceTable", "sourceId", "payload", "createdAt",
           "consumedAt", "consumerRef"
    FROM ops.intake_event_inbox WHERE "id" = ${id}::uuid`
  return rows[0] ?? null
}

/** Unconsumed rows older than `olderThan` (the fast path had its chance), oldest first. */
export async function listUnconsumed(
  olderThan: Date,
  limit = 50,
  db: Db = opsDb
): Promise<Array<{ id: string; createdAt: Date }>> {
  return db.$queryRaw<Array<{ id: string; createdAt: Date }>>`
    SELECT "id"::text AS "id", "createdAt" FROM ops.intake_event_inbox
    WHERE "consumedAt" IS NULL AND "createdAt" < ${olderThan}
    ORDER BY "createdAt" ASC LIMIT ${limit}`
}

/** The oldest unconsumed row's age, for the health check (null when the inbox is empty). */
export async function oldestUnconsumed(db: Db = opsDb): Promise<Date | null> {
  const rows = await db.$queryRaw<Array<{ oldest: Date | null }>>`
    SELECT min("createdAt") AS "oldest" FROM ops.intake_event_inbox WHERE "consumedAt" IS NULL`
  return rows[0]?.oldest ?? null
}

/** How many rows wait, for the banner and Settings › Intake. */
export async function countUnconsumed(db: Db = opsDb): Promise<number> {
  const rows = await db.$queryRaw<Array<{ n: bigint }>>`
    SELECT count(*) AS "n" FROM ops.intake_event_inbox WHERE "consumedAt" IS NULL`
  return Number(rows[0]?.n ?? 0)
}

/**
 * Claim a row: only the first caller gets `true`. Called inside the transaction that writes the row's records,
 * so the claim and the records commit together or not at all.
 */
export async function markConsumed(tx: Db, id: string, consumerRef: string): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    UPDATE ops.intake_event_inbox SET "consumedAt" = now(), "consumerRef" = ${consumerRef}
    WHERE "id" = ${id}::uuid AND "consumedAt" IS NULL
    RETURNING "id"::text AS "id"`
  return rows.length === 1
}

/** The website's route (admin · both · ops) through `ops.intake_route_status`; 'admin' when it cannot be read. */
export async function readIntakeRoute(db: Db = opsDb): Promise<'admin' | 'both' | 'ops'> {
  try {
    const rows = await db.$queryRaw<
      Array<{ route: string }>
    >`SELECT route FROM ops.intake_route_status`
    const r = rows[0]?.route
    return r === 'both' || r === 'ops' ? r : 'admin'
  } catch {
    return 'admin'
  }
}

/** "Send a test submission" (board 235): one flagged row through the same outbox. Returns its id. */
export async function sendTestEvent(db: Db = opsDb): Promise<string> {
  const rows = await db.$queryRaw<
    Array<{ id: string }>
  >`SELECT ops.intake_test_event()::text AS "id"`
  return rows[0]!.id
}

export interface IntakeDay {
  /** YYYY-MM-DD in Gulf time. */
  day: string
  /** Outbox rows the website wrote (each is one website rfq or callback_lead row: the legacy count). */
  written: number
  /** Rows Ops consumed into a website_submission. */
  recorded: number
  /** Rows not consumed. */
  waiting: number
  /** The slowest consume that day, in seconds (null when none). */
  slowestSeconds: number | null
}

/**
 * The dark-run evidence (S19-T06, board 235 monitor card): per Gulf day for the last `days`, outbox rows written
 * vs consumed into Ops submissions vs still waiting, and the slowest consume. Test rows are left out. The
 * legacy count is the outbox's own: every row names its website rfqs / callback_leads id.
 */
export async function dailyIntake(
  days = 7,
  db: Db = opsDb,
  now = new Date()
): Promise<IntakeDay[]> {
  const since = new Date(now.getTime() - days * 86_400_000)
  const rows = await db.$queryRaw<
    Array<{
      day: string
      written: bigint
      recorded: bigint
      waiting: bigint
      slowest: number | null
    }>
  >`
    SELECT to_char(e."createdAt" AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS "day",
           count(*) AS "written",
           count(s."id") AS "recorded",
           count(*) FILTER (WHERE e."consumedAt" IS NULL) AS "waiting",
           max(extract(epoch FROM (e."consumedAt" - e."createdAt")))::float8 AS "slowest"
    FROM ops.intake_event_inbox e
    LEFT JOIN ops.website_submission s ON s."deliveryId" = e."id"::text
    WHERE e."createdAt" >= ${since} AND e."sourceTable" <> 'test'
    GROUP BY 1 ORDER BY 1 DESC`
  return rows.map((r) => ({
    day: r.day,
    written: Number(r.written),
    recorded: Number(r.recorded),
    waiting: Number(r.waiting),
    slowestSeconds: r.slowest === null ? null : Math.round(r.slowest),
  }))
}
