import 'server-only'
import { opsDb } from '@indus/ops-db'
import { zohoMessageText } from '../../lib/system-banner-rules'
import { raiseNotification } from '../notify/raise'
import { resolveNotifications } from '../notify/resolve'
import { systemStateInputs } from './system-states'

/**
 * The integrations health check (S36-T01, board 220), run by ops.integrations.health every five minutes from
 * the database only: raise or resolve "Zoho Books sync failing" (Owner and Helper) and "Today's rates have not
 * arrived" (Owner), and mark a rate-limited Zoho connection degraded (or back to connected).
 */
const ZOHO_KEY = 'zoho_sync_failing'
const fxKey = (day: string) => `fx_stale:${day}`

export async function integrationsHealthCheck(): Promise<{ zoho: string; fx: string; ai: string }> {
  const now = new Date()
  const s = await systemStateInputs(now)
  if (s.zoho?.state === 'failing')
    await raiseNotification({
      event: 'zoho_sync_failing',
      severity: 'warning',
      title: 'Zoho Books sync is failing.',
      body: `Invoices and payments are not updating. Zoho says: ${zohoMessageText(s.zoho.message)}`,
      dedupeKey: ZOHO_KEY,
      actionUrl: '/settings/accounting',
      audience: 'all',
    })
  else await resolveNotifications(ZOHO_KEY, now)
  await opsDb.integrationConnection.updateMany({
    where: {
      provider: 'zoho_books',
      status: s.zoho?.state === 'degraded' ? 'connected' : 'degraded',
    },
    data: { status: s.zoho?.state === 'degraded' ? 'degraded' : 'connected' },
  })
  const day = new Date(now.getTime() + 4 * 3_600_000).toISOString().slice(0, 10)
  if (s.fxLatest !== undefined)
    await raiseNotification({
      event: 'fx_stale',
      title: 'Today’s CBUAE rates have not arrived.',
      body: `Pricing uses the rates of ${s.fxLatest ?? 'the last day on record'} until they do.`,
      dedupeKey: fxKey(day),
      actionUrl: '/settings/pricing',
    })
  else await resolveNotifications(fxKey(day), now)
  return {
    zoho: s.zoho?.state ?? 'ok',
    fx: s.fxLatest !== undefined ? 'stale' : 'ok',
    ai: s.ai ? 'open' : 'closed',
  }
}
