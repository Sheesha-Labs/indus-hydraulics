import 'server-only'
import { INTAKE_EVENT_NAME } from '@indus/intake'
import {
  cutoverTransitionError,
  evidenceError,
  isCutoverStep,
  signoffError,
  type CutoverEvidence,
  type CutoverStepKey,
  type CutoverStepStatus,
} from '@indus/ops-core'
import { opsDb, type Prisma } from '@indus/ops-db'
import { emitEvents } from '../../inngest/emit-batch'
import { SafeError } from '../../lib/safe-message'
import { setActor, writeTracked } from '../assistant/write-tracked'
import { raiseNotification } from '../notify/raise'
import { settingSubjectId } from './subject-id'

/**
 * The cutover checklist (S21-T01, board 237, ADR-26). Seven ops.checklist_item rows ('cutover'), run once:
 *
 *   setCutoverStepStatus  To do → In progress → Done (forward only); Done needs evidence. An ownerOnly step marked
 *                         done by the Owner is signed in the same write; by the Helper it waits for the Owner.
 *   signOffCutoverStep    the Owner signs an ownerOnly step that is done.
 *   rollbackIntake        the route goes back to 'admin' through ops.set_intake_route (the only write Operations
 *                         makes to the website's schema), step 4 turns Rolled back, both users are told.
 *   replayQueuedSubmissions  every outbox row not yet consumed is sent to ops.intake.consume again (the claim in the
 *                         consumer makes a repeat a no-op); the two-minute sweep catches anything still missed.
 *
 * Every change writes one activity row (subject settings · cutover.<key>) in its transaction; notifications are
 * raised after the commit (they read the pool).
 */
type Actor = { id: string; role: string; name?: string | null }

export function cutoverSubjectId(key: CutoverStepKey): string {
  return settingSubjectId(`cutover.${key}`)
}

async function stepRow(tx: Prisma.TransactionClient, key: CutoverStepKey) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id::text AS id FROM ops.checklist_item WHERE checklist = 'cutover' AND key = ${key} FOR UPDATE`
  if (!rows[0]) throw new SafeError('That cutover step does not exist.')
  return tx.checklistItem.findUniqueOrThrow({ where: { id: rows[0].id } })
}

export async function setCutoverStepStatus(
  actor: Actor,
  input: { key: string; status: 'in_progress' | 'done'; evidence?: CutoverEvidence | null },
  db: typeof opsDb = opsDb,
  now = new Date()
): Promise<{ status: CutoverStepStatus; awaitingSignoff: boolean }> {
  if (!isCutoverStep(input.key)) throw new SafeError('That cutover step does not exist.')
  const key = input.key
  if (input.status === 'done') {
    const e = evidenceError(input.evidence)
    if (e) throw new SafeError(e)
  }
  const out = await db.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const row = await stepRow(tx, key)
    const err = cutoverTransitionError(row.status as CutoverStepStatus, input.status)
    if (err) throw new SafeError(err)
    const signs = input.status === 'done' && row.ownerOnly && actor.role === 'owner'
    const data: Prisma.ChecklistItemUpdateInput =
      input.status === 'in_progress'
        ? { status: 'in_progress', startedAt: row.startedAt ?? now }
        : {
            status: 'done',
            startedAt: row.startedAt ?? now,
            doneById: actor.id,
            doneAt: now,
            evidence: (input.evidence ?? {}) as Prisma.InputJsonValue,
            ...(signs ? { signedOffById: actor.id, signedOffAt: now } : {}),
          }
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: actor.id },
        subjectType: 'settings',
        subjectId: cutoverSubjectId(key),
        changes: [
          {
            field: `cutover.${key}.status`,
            before: row.status,
            after: input.status,
            kind: 'status',
          },
        ],
        note: `Cutover step ${row.position} “${row.label}”: ${input.status === 'done' ? 'done' : 'in progress'}${signs ? ' and signed off' : ''}`,
      },
      (t) => t.checklistItem.update({ where: { id: row.id }, data })
    )
    return {
      status: input.status as CutoverStepStatus,
      awaitingSignoff: input.status === 'done' && row.ownerOnly && !signs,
      label: row.label,
      position: row.position,
    }
  })
  if (out.awaitingSignoff)
    await raiseNotification({
      event: 'other',
      severity: 'info',
      title: `Cutover step ${out.position} is waiting for your sign-off`,
      body: `“${out.label}” was marked done. Sign it off in Settings › Data › Cutover.`,
      dedupeKey: `cutover:${key}:signoff`,
      actionUrl: '/settings/intake/cutover',
    })
  return { status: out.status, awaitingSignoff: out.awaitingSignoff }
}

export async function signOffCutoverStep(
  actor: Actor,
  input: { key: string },
  db: typeof opsDb = opsDb,
  now = new Date()
): Promise<{ signedOffAt: string }> {
  if (!isCutoverStep(input.key)) throw new SafeError('That cutover step does not exist.')
  const key = input.key
  await db.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const row = await stepRow(tx, key)
    const err = signoffError(
      {
        ownerOnly: row.ownerOnly,
        status: row.status as CutoverStepStatus,
        signedOffAt: row.signedOffAt,
      },
      actor.role
    )
    if (err) throw new SafeError(err)
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: actor.id },
        subjectType: 'settings',
        subjectId: cutoverSubjectId(key),
        changes: [
          {
            field: `cutover.${key}.signoff`,
            before: null,
            after: now.toISOString(),
            kind: 'decision',
          },
        ],
        note: `Cutover step ${row.position} “${row.label}” signed off`,
      },
      (t) =>
        t.checklistItem.update({
          where: { id: row.id },
          data: { signedOffById: actor.id, signedOffAt: now },
        })
    )
  })
  return { signedOffAt: now.toISOString() }
}

/**
 * Point website intake at the old admin again. The reason is required and recorded on the route change; the step
 * turns Rolled back. Nothing queued for Operations is lost: unconsumed rows stay and replay when switched back.
 */
export async function rollbackIntake(
  actor: Actor,
  input: { reason: string },
  db: typeof opsDb = opsDb,
  now = new Date()
): Promise<{ previous: string }> {
  const reason = input.reason.trim()
  if (reason.length < 5)
    throw new SafeError('Give the reason for rolling back (5 characters or more).')
  const previous = await db.$transaction(async (tx) => {
    await setActor(tx, { kind: 'user', id: actor.id })
    const row = await stepRow(tx, 'intake_switch')
    let prev: string
    try {
      const r = await tx.$queryRaw<Array<{ prev: string }>>`
        SELECT ops.set_intake_route('admin', ${reason}) AS prev`
      prev = r[0]?.prev ?? 'admin'
    } catch (e) {
      console.error('[cutover] set_intake_route failed', e)
      throw new SafeError(
        'The website route could not be changed. Nothing was switched; try again.'
      )
    }
    if (prev === 'admin') throw new SafeError('Website intake already goes to the old admin.')
    await writeTracked(
      tx,
      {
        actor: { kind: 'user', id: actor.id },
        subjectType: 'settings',
        subjectId: cutoverSubjectId('intake_switch'),
        changes: [
          { field: 'intake.route', before: prev, after: 'admin', kind: 'settings' },
          {
            field: 'cutover.intake_switch.status',
            before: row.status,
            after: 'rolled_back',
            kind: 'status',
          },
        ],
        note: `Intake route changed ${prev} → admin · ${reason.slice(0, 300)}`,
      },
      (t) =>
        t.checklistItem.update({
          where: { id: row.id },
          data: {
            status: 'rolled_back',
            doneById: null,
            doneAt: null,
            detail: {
              rolledBackAt: now.toISOString(),
              rolledBackById: actor.id,
              reason,
            } as Prisma.InputJsonValue,
          },
        })
    )
    return prev
  })
  await raiseNotification({
    event: 'intake_not_reaching',
    severity: 'warning',
    title: 'Website intake rolled back to the old admin',
    body: `${actor.name ?? 'Someone'} rolled back: ${reason.slice(0, 200)}. Forms and call-backs go to the old admin until intake is switched back.`,
    dedupeKey: `cutover:intake:rolled_back:${now.toISOString().slice(0, 16)}`,
    actionUrl: '/settings/intake/cutover',
    audience: 'all',
  })
  return { previous }
}

/** Send every unconsumed outbox row to the consumer again. Returns how many were sent. */
export async function replayQueuedSubmissions(
  db: typeof opsDb = opsDb,
  now = new Date()
): Promise<number> {
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT "id"::text AS "id" FROM ops.intake_event_inbox WHERE "consumedAt" IS NULL ORDER BY "createdAt" ASC LIMIT 500`
  if (!rows.length) return 0
  const stamp = now.getTime()
  await emitEvents(
    rows.map((r) => ({
      name: INTAKE_EVENT_NAME,
      id: `intake:${r.id}:replay:${stamp}`,
      data: { id: r.id },
    }))
  )
  return rows.length
}
