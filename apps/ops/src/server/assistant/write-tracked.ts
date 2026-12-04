import 'server-only'
import { Prisma, type $Enums } from '@indus/ops-db'

/**
 * Tracked writes (S05-T02, apps/ops/CLAUDE.md §6.7): every Assistant mutation of business data runs inside
 * `writeTracked`, which performs the change (`apply`) and records one `activity_event` per changed field with
 * its before and after, the actor and the action. The log, Why? and undo read these rows; nothing the
 * Assistant changes is invisible.
 *
 * `writeTracked.guard.test.ts` fails the build when a module under server/assistant/actions mutates a model
 * outside a writeTracked callback.
 */
export interface TrackedChange {
  field: string
  before: unknown
  after: unknown
  kind: $Enums.ActivityKind
  /** Hidden from a Helper without canSeeMargins (cost, margin, sell). */
  sensitive?: boolean
  /** S06-T07: the row this change reverses (undo, revert). */
  revertsEventId?: string | null
}

export interface TrackedWrite {
  actor: { kind: $Enums.ActorKind; id?: string | null }
  actionId?: string | null
  enquiryId?: string | null
  subjectType: $Enums.RecordType
  subjectId: string
  changes: TrackedChange[]
  note?: string | null
  /**
   * S36-T02 (board 221): how sure the writer is. An Assistant write marked unsure is refused — nothing unsure is
   * written into a record — unless it is a person's choice (`source: 'unsure_choice'`).
   */
  confidence?: 'sure' | 'likely' | 'unsure'
  source?: 'unsure_choice'
}

/** An Assistant write of an Unsure value, refused before anything is written. */
export class UnsureWriteError extends Error {
  constructor(subject: string) {
    super(`Refused: an unsure value was about to be written to ${subject}. Ask a person instead.`)
    this.name = 'UnsureWriteError'
  }
}

/**
 * A value for a Json column, or nothing: a null before/after is left out so the column stays SQL NULL.
 * (Prisma.DbNull is matched by class identity. In `next dev` the client lives on globalThis across reloads
 * while `Prisma` is re-imported, so the marker stopped matching and a null was stored as `{}`, which History
 * printed. Leaving the key out needs no marker.)
 */
function json(
  key: 'before' | 'after',
  v: unknown
): Partial<Record<'before' | 'after', Prisma.InputJsonValue>> {
  return v === undefined || v === null ? {} : { [key]: v as Prisma.InputJsonValue }
}

/** Sets the session actor the assistant_action trigger reads for event rows, for this transaction only. */
export async function setActor(
  tx: Prisma.TransactionClient,
  actor: { kind: $Enums.ActorKind; id?: string | null }
): Promise<void> {
  await tx.$executeRaw`SELECT set_config('ops.actor_kind', ${actor.kind}, true), set_config('ops.actor_id', ${actor.id ?? ''}, true)`
}

/**
 * Runs `apply` (the mutation), then records the changes. Unchanged fields (before === after by JSON) are not
 * recorded; a write with no real change records nothing.
 */
export async function writeTracked<T>(
  tx: Prisma.TransactionClient,
  write: TrackedWrite,
  apply: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  if (
    write.actor.kind === 'assistant' &&
    write.confidence === 'unsure' &&
    write.source !== 'unsure_choice'
  )
    throw new UnsureWriteError(`${write.subjectType} ${write.subjectId}`)
  const result = await apply(tx)
  // A reversal is recorded even when the value happens to match: the row says what was undone.
  const changed = write.changes.filter(
    (c) => c.revertsEventId || JSON.stringify(c.before) !== JSON.stringify(c.after)
  )
  if (changed.length > 0) {
    await tx.activityEvent.createMany({
      data: changed.map((c) => ({
        actorKind: write.actor.kind,
        actorId: write.actor.id ?? null,
        actionId: write.actionId ?? null,
        enquiryId: write.enquiryId ?? null,
        subjectType: write.subjectType,
        subjectId: write.subjectId,
        kind: c.kind,
        field: c.field,
        ...json('before', c.before),
        ...json('after', c.after),
        note: write.note ?? null,
        sensitive: c.sensitive ?? false,
        revertsEventId: c.revertsEventId ?? null,
      })),
    })
    // S20 (ADR-11): a record the history import created is someone's once anyone but the import changes it, so
    // undoing the import keeps it. Matches nothing for a record that was never imported.
    if (write.actor.kind !== 'import')
      await tx.importedRecord.updateMany({
        where: {
          recordType: write.subjectType,
          recordId: write.subjectId,
          touchedAt: null,
          undoneAt: null,
        },
        data: {
          touchedAt: new Date(),
          touchedReason:
            write.actor.kind === 'user'
              ? 'changed by a person'
              : `changed by the ${write.actor.kind}`,
        },
      })
  }
  return result
}
