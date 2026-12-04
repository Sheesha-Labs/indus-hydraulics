import 'server-only'
import { etaSeconds, shouldWrite, type JobSample, type LastWrite } from '@indus/ops-core'
import { opsDb, type $Enums, type Prisma } from '@indus/ops-db'
import { raiseNotification } from '../notify/raise'

/**
 * Long-job progress (S36-T04, board 223): a job starts a row, reports as it goes (at most once per 5 % or 10 s;
 * the caller keeps the last write and the samples between steps, so there are no extra reads), and finishes once.
 * Finishing notifies the person who started it ("Finished: …"); failing raises action_failed. Today shows a card
 * for each running job and for ten minutes after it finishes.
 */
export type JobKind =
  | 'mail_backfill'
  | 'history_import'
  | 'extraction'
  | 'tender_read'
  | 'capture'
  | 'research'
  | 'export'
  | 'data_deletion'
export type JobUnit = 'emails' | 'pages' | 'lines' | 'records' | 'files' | 'steps'

export interface JobState {
  id: string
  total: number | null
  last: LastWrite | null
  samples: JobSample[]
}

export async function startJob(j: {
  kind: JobKind
  label: string
  unit: JobUnit
  total?: number | null
  subject?: { type: $Enums.RecordType; id: string } | null
  startedById?: string | null
  notifyUserIds?: string[]
}): Promise<JobState> {
  const row = await opsDb.jobProgress.create({
    data: {
      kind: j.kind,
      label: j.label,
      unit: j.unit,
      total: j.total ?? null,
      subjectType: j.subject?.type ?? null,
      subjectId: j.subject?.id ?? null,
      startedById: j.startedById ?? null,
      notifyUserIds: j.notifyUserIds ?? (j.startedById ? [j.startedById] : []),
    },
    select: { id: true },
  })
  const now = Date.now()
  return {
    id: row.id,
    total: j.total ?? null,
    last: { done: 0, at: now },
    samples: [{ done: 0, at: now }],
  }
}

/** Report `done`; returns the new state (pass it to the next step). Writes only when the throttle allows. */
export async function reportProgress(
  s: JobState,
  done: number,
  extra?: Prisma.InputJsonValue
): Promise<JobState> {
  const at = Date.now()
  const samples = [...s.samples, { done, at }].slice(-8)
  if (!shouldWrite(s.last, { done, at, total: s.total })) return { ...s, samples }
  await opsDb.jobProgress.update({
    where: { id: s.id },
    data: {
      done,
      etaSeconds: etaSeconds(samples, s.total),
      updatedAt: new Date(at),
      ...(extra ? { extra } : {}),
    },
  })
  return { ...s, samples, last: { done, at } }
}

export async function finishJob(
  s: Pick<JobState, 'id'>,
  status: 'finished' | 'failed' | 'cancelled'
): Promise<void> {
  const row = await opsDb.jobProgress.update({
    where: { id: s.id },
    data: {
      status,
      finishedAt: new Date(),
      updatedAt: new Date(),
      etaSeconds: null,
    },
    select: { label: true, notifyUserIds: true, total: true },
  })
  if (status === 'finished' && row.total !== null)
    await opsDb.jobProgress.update({ where: { id: s.id }, data: { done: row.total } })
  if (!row.notifyUserIds.length || status === 'cancelled') return
  await raiseNotification({
    event: status === 'finished' ? 'job_finished' : 'action_failed',
    title: status === 'finished' ? `Finished: ${row.label}` : `Stopped: ${row.label}`,
    dedupeKey: `job:${s.id}`,
    audience: row.notifyUserIds,
    ...(status === 'finished' ? { doneByAssistant: true } : {}),
  })
}
