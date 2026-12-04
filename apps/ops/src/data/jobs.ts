import 'server-only'
import { formatEta } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'

/**
 * Today's long-job cards (S36-T04, board 223): jobs this person started or is told about, running or finished in
 * the last ten minutes. One indexed read.
 */
export interface ActiveJob {
  id: string
  label: string
  percent: number | null
  line: string
  status: string
}

export async function listActiveJobs(userId: string, now = new Date()): Promise<ActiveJob[]> {
  const rows = await opsDb.jobProgress.findMany({
    where: {
      OR: [{ startedById: userId }, { notifyUserIds: { has: userId } }],
      AND: [{ OR: [{ status: 'running' }, { finishedAt: { gte: new Date(now.getTime() - 10 * 60_000) } }] }],
    },
    orderBy: { startedAt: 'desc' },
    take: 5,
    select: { id: true, label: true, unit: true, total: true, done: true, etaSeconds: true, status: true },
  })
  return rows.map((r) => {
    const percent = r.total ? Math.min(100, Math.round((r.done / r.total) * 100)) : null
    const counts = r.total
      ? `${r.done.toLocaleString('en-US')} of ${r.total.toLocaleString('en-US')} ${r.unit}`
      : `${r.done.toLocaleString('en-US')} ${r.unit}`
    const eta = r.status === 'running' ? formatEta(r.etaSeconds) : r.status === 'finished' ? 'finished' : r.status
    return { id: r.id, label: r.label, percent, line: eta ? `${counts} · ${eta}` : counts, status: r.status }
  })
}
