import { env } from '../lib/env'
import { EXPORT_ENTITIES } from '../server/export/entities'
import { finishJob, reportProgress, startJob } from '../server/jobs/progress'
import { opsDb } from '@indus/ops-db'
import {
  announceExport,
  assembleExport,
  EXPORT_REQUESTED,
  exportEntity,
  failExport,
  finishExport,
  markRunning,
  type EntityPart,
} from '../server/export/run'
import { defineOpsFunction } from './define'

/**
 * ops.export.all (S34-T04, board 217): `ops/export.requested` { exportId }. One step per record type (CSV in
 * ops-backup, pages of 500 rows), one step to pack the ZIP parts and manifest, one to store the hashed link and
 * email the Owner (the token never leaves that step). One export at a time across the account; runs while paused (it is the Owner's own request and
 * sends only to them). On failure the partial objects are removed and the Owner is told.
 */
export const exportAll = defineOpsFunction(
  {
    id: 'ops.export.all',
    lane: 'bulk',
    perKey: { key: '"export"', limit: 1 },
    retries: 2,
    pause: 'exempt',
    onFailure: async ({ event, step }) => {
      const exportId = String(
        (event.data.event as { data?: { exportId?: string } }).data?.exportId ?? ''
      )
      if (exportId) await step.run('fail', () => failExport(exportId, []))
    },
  },
  { event: EXPORT_REQUESTED },
  async ({ event, step }) => {
    const exportId = String(event.data.exportId)
    await step.run('start', () => markRunning(exportId))
    // S36-T04 (board 223): a progress card on Today, one step per table.
    let job = await step.run('job-start', () => startExportJob(exportId, EXPORT_ENTITIES.length))
    const parts: EntityPart[] = []
    for (const [i, e] of EXPORT_ENTITIES.entries()) {
      parts.push(await step.run(`csv-${e.key}`, () => exportEntity(exportId, e)))
      const current = job
      job = await step.run(`job-${e.key}`, () => reportProgress(current, i + 1))
    }
    const packed = await step.run('pack', () => assembleExport(exportId, parts))
    const counts = Object.fromEntries(parts.map((p) => [p.key, p.rows]))
    // The plain link token never leaves this step (only its hash is stored); a retry issues a fresh one.
    await step.run('link-and-email', async () => {
      const link = await finishExport(exportId, { ...packed, counts })
      await announceExport(exportId, link.token, env().NEXT_PUBLIC_OPS_BASE_URL ?? '')
      return { expiresAt: link.expiresAt }
    })
    const done = job
    await step.run('job-finish', () => finishJob(done, 'finished'))
    return {
      exportId,
      parts: packed.partFileIds.length,
      rows: Object.values(counts).reduce((a, b) => a + b, 0),
    }
  }
)

/** The export's progress card: started by the person who asked for it. */
async function startExportJob(exportId: string, tables: number) {
  const x = await opsDb.dataExport.findUnique({
    where: { id: exportId },
    select: { requestedById: true },
  })
  return startJob({
    kind: 'export',
    label: 'Exporting everything',
    unit: 'files',
    total: tables,
    startedById: x?.requestedById ?? null,
  })
}
