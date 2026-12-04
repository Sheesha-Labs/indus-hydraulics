import { getSettings } from '../server/settings/get'
import { purgeClient } from '../server/gmail/purge'
import {
  BATCH,
  databaseBusy,
  RETENTION_PURGE_REQUESTED,
  purgeMessageBatch,
  purgeOldExports,
  retentionCutoff,
  wouldPurge,
  writePurgeReceipt,
  type PurgeCounts,
} from '../server/privacy/retention'
import { defineOpsFunction } from './define'

/**
 * ops.retention.purge (S34-T06, §4.8): Sundays 02:00 GST and the Owner's "Run purge now"
 * (`ops/retention.purge.requested`). Runs only on the ops_maint client, in batches of 500 with a short sleep
 * between; waits an hour when the database is busy. Dry run (the default) changes nothing and records what it
 * would remove; live removes message bodies and mail files past retention and old exports. One receipt per run.
 * Never touches Gmail, generated documents or extracted data.
 */
const MAX_BATCHES = 400

export const retentionPurge = defineOpsFunction(
  {
    id: 'ops.retention.purge',
    lane: 'bulk',
    perKey: { key: '"retention"', limit: 1 },
    retries: 2,
    pause: 'skip',
  },
  [{ cron: 'TZ=Asia/Dubai 0 2 * * 0' }, { event: RETENTION_PURGE_REQUESTED }],
  async ({ step }) => {
    const started = Date.now()
    const plan = await step.run('plan', async () => {
      const [retention, mode] = await getSettings(['retention', 'retention.purge_mode'] as const)
      const now = new Date()
      return {
        cutoff: retentionCutoff(now, retention.years).toISOString(),
        mode: mode.mode,
        now: now.toISOString(),
      }
    })
    if (await step.run('busy', () => databaseBusy(purgeClient()))) {
      await step.sleep('wait-an-hour', '1h')
    }
    const cutoff = new Date(plan.cutoff)
    let counts: PurgeCounts
    if (plan.mode === 'dry_run') {
      counts = await step.run('count', () => wouldPurge(purgeClient(), cutoff, new Date(plan.now)))
    } else {
      counts = { messages: 0, files: 0, bytes: 0, documentTexts: 0, exports: 0 }
      for (let i = 0; i < MAX_BATCHES; i += 1) {
        const b = await step.run(`batch-${i}`, () => purgeMessageBatch(purgeClient(), cutoff))
        counts = {
          messages: counts.messages + b.messages,
          files: counts.files + b.files,
          bytes: counts.bytes + b.bytes,
          documentTexts: counts.documentTexts + b.documentTexts,
          exports: 0,
        }
        if (b.messages < BATCH) break
        await step.sleep(`gap-${i}`, '2s')
      }
      counts.exports = await step.run('exports', () =>
        purgeOldExports(purgeClient(), new Date(plan.now))
      )
    }
    await step.run('receipt', () =>
      writePurgeReceipt(purgeClient(), {
        mode: plan.mode,
        cutoff,
        counts,
        durationMs: Date.now() - started,
      })
    )
    return { mode: plan.mode, ...counts }
  }
)
