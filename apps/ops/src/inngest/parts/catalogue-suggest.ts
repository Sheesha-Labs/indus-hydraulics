import {
  MAX_ATTEMPTS,
  scanSuggestions,
  sendSuggestion,
  syncSuggestionStatuses,
  websiteConfigured,
} from '../../server/parts/catalogue-suggest'
import { opsDb } from '@indus/ops-db'
import { defineOpsFunction } from '../define'

/**
 * ops.catalogue.suggest.scan (S29-T05, board 166): working-day nights, part_stat sets each part's suggestion status
 * against the threshold (settings parts.catalogue_suggest); rows the website failed on (5xx, network) are retried
 * here, at most 3 attempts. Sending a new suggestion is the Owner's "Send" on the page.
 * ops.catalogue.status.sync: nightly, a suggested product that is now live on the website marks the part published.
 * Never emails anyone. House lane, one run at a time; skipped while paused.
 */
export const catalogueSuggestScan = defineOpsFunction(
  {
    id: 'ops.catalogue.suggest.scan',
    lane: 'house',
    retries: 2,
    pause: 'skip',
    perKey: { key: '"catalogue-suggest"', limit: 1 },
  },
  { cron: 'TZ=Asia/Dubai 0 2 * * 1-5' },
  async ({ step }) => {
    const scan = await step.run('scan', () => scanSuggestions())
    const retried = await step.run('retry', async () => {
      if (!websiteConfigured()) return 0
      const rows = await opsDb.catalogueSuggestion.findMany({
        where: { status: 'suggested', attempts: { gt: 0, lt: MAX_ATTEMPTS } },
        take: 20,
        select: { id: true },
      })
      for (const r of rows) await sendSuggestion(r.id)
      return rows.length
    })
    return { ...scan, retried }
  }
)

export const catalogueStatusSync = defineOpsFunction(
  {
    id: 'ops.catalogue.status.sync',
    lane: 'house',
    retries: 2,
    pause: 'skip',
    perKey: { key: '"catalogue-sync"', limit: 1 },
  },
  { cron: 'TZ=Asia/Dubai 15 2 * * *' },
  async ({ step }) => step.run('sync', () => syncSuggestionStatuses())
)
