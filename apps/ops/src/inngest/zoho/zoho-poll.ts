import {
  advanceCursor,
  cursorFor,
  pollPage,
  zohoPollDue,
  zohoReady,
  ZOHO_MODULES,
} from '../../server/zoho/poll'
import { billsGranted, pollBills } from '../../server/zoho/bills'
import { zohoClient } from '../../server/zoho/client'
import { sweepDueItems } from '../../server/zoho/outbox'
import { defineOpsFunction } from '../define'

/**
 * ops.zoho.poll (S20-T01, 08-map-integrations §4.4): every 15 minutes in UAE working hours and hourly otherwise.
 * Three cron triggers instead of one 15-minute cron all day, so the off-hours ticks are hourly by schedule (Inngest
 * executions are counted per run); the handler still checks the work calendar, so a public holiday inside the
 * working-hours cron runs only on the hour. Each module pages until it reaches the stored cursor less 10 minutes;
 * each page is its own step and is written before the cursor moves. One Zoho function at a time per organisation.
 */
export const zohoPoll = defineOpsFunction(
  {
    id: 'ops.zoho.poll',
    lane: 'house',
    perKey: { key: '"zoho-org"', limit: 1 },
    retries: 3,
    pause: 'exempt',
  },
  [
    { cron: 'TZ=Asia/Dubai */15 8-17 * * 1-5' },
    { cron: 'TZ=Asia/Dubai 0 0-7,18-23 * * *' },
    { cron: 'TZ=Asia/Dubai 0 8-17 * * 0,6' },
  ],
  async ({ step }) => {
    // S27-T01: the outbox's due pushes are asked again first (retries at their backoff; no new function).
    await step.run('outbox', () => sweepDueItems())
    const due = await step.run('due', async () => (await zohoReady()) && zohoPollDue())
    if (!due) return { skipped: true }
    const out: Record<string, { pages: number; written: number; observations: number }> = {}
    for (const mod of ZOHO_MODULES) {
      const { since } = await step.run(`cursor-${mod}`, async () => {
        const c = await cursorFor(mod)
        return { since: c.since?.toISOString() ?? null }
      })
      let page = 1
      let newest: string | null = null
      const totals = { pages: 0, written: 0, observations: 0 }
      for (;;) {
        const r = await step.run(`page-${mod}-${page}`, () =>
          pollPage(mod, page, since ? new Date(since) : null)
        )
        totals.pages += 1
        totals.written += r.written
        totals.observations += r.observations
        if (r.newest && (!newest || r.newest > newest)) newest = r.newest
        if (!r.more) break
        page += 1
        await step.sleep(`breathe-${mod}-${page}`, '2s')
      }
      await step.run(`advance-${mod}`, () => advanceCursor(mod, newest, totals.pages))
      out[mod] = totals
    }
    // S26-T04: supplier bills become supplier invoices and order costs, once the Owner granted bills read access.
    const bills = await step.run('bills', async () =>
      (await billsGranted()) ? pollBills(await zohoClient()) : { booked: 0, unmatched: 0 }
    )
    return { ...out, bills }
  }
)
