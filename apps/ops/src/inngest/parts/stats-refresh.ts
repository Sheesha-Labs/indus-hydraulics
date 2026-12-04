import { partBatch, PART_STATS_BATCH, refreshPartStats } from '../../server/parts/stats'
import { defineOpsFunction } from '../define'

/**
 * ops.parts.stats.refresh (S29-T01, board 162): nightly, every part's ops.part_stat row is rewritten in batches of at
 * most 500, each batch its own step, 2 seconds apart. Never emails anyone. House lane, one run at a time; skipped
 * while paused.
 *
 * (decision) Nightly only: the plan's event triggers (quote confirmed, quotation sent) with a debounce would rerun
 * the whole table on every capture; the part page reads its own history live, so a day-old aggregate is enough.
 */
export const partsStatsRefresh = defineOpsFunction(
  {
    id: 'ops.parts.stats.refresh',
    lane: 'house',
    retries: 2,
    pause: 'skip',
    perKey: { key: '"parts-stats"', limit: 1 },
  },
  { cron: 'TZ=Asia/Dubai 30 1 * * *' },
  async ({ step }) => {
    let cursor: string | null = null
    let total = 0
    for (let n = 0; n < 200; n++) {
      const ids: string[] = await step.run(`batch-${n}`, async () => {
        const batch = await partBatch(cursor)
        await refreshPartStats(batch)
        return batch
      })
      total += ids.length
      if (ids.length < PART_STATS_BATCH) break
      cursor = ids[ids.length - 1]!
      await step.sleep(`pause-${n}`, '2s')
    }
    return { parts: total }
  }
)
