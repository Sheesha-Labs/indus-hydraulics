import 'server-only'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../../lib/access-core'
import { getSettingEntry } from '../../server/settings/get'
import { mappingView, type MappingView } from '../../server/zoho/mapping'
import { syncLog, type SyncLogRow } from '../../server/zoho/outbox'

/**
 * Board 205 · Settings › Accounting (S27-T01): the Zoho Books connection's state, the mapping a push needs, the sync
 * direction, the sync log (outbox and reads) and the accountant's address for the month pack. The connection itself
 * (connect, organisation, write access) stays on Settings › Integrations.
 */
export interface AccountingView {
  isOwner: boolean
  connection: {
    status: 'not_connected' | 'connected' | 'disconnected' | 'paused'
    orgName: string | null
    readOnly: boolean
    pushMode: 'dry_run' | 'live'
    pausedAt: string | null
    lastSyncAt: string | null
  }
  mapping: MappingView
  log: SyncLogRow[]
  waiting: { queued: number; errors: number; paused: number }
  accountantEmail: string | null
  moneyVersion: number
}

export async function getAccountingView(user: OpsUser): Promise<AccountingView> {
  const [conn, zoho, mapping, log, counts, money] = await Promise.all([
    opsDb.integrationConnection.findUnique({
      where: { provider: 'zoho_books' },
      select: { status: true, orgName: true, readOnly: true, pausedAt: true, lastSyncAt: true },
    }),
    opsDb.settingsEntry.findUnique({ where: { key: 'zoho' }, select: { value: true } }),
    mappingView(),
    syncLog(40),
    opsDb.zohoPushItem.groupBy({ by: ['status'], _count: { _all: true } }),
    getSettingEntry('money'),
  ])
  const n = (s: string) => counts.find((c) => c.status === s)?._count._all ?? 0
  const status = conn?.pausedAt
    ? 'paused'
    : conn?.status === 'connected' || conn?.status === 'degraded'
      ? 'connected'
      : conn?.status === 'disconnected' || conn?.status === 'error'
        ? 'disconnected'
        : 'not_connected'
  return {
    isOwner: user.role === 'owner',
    connection: {
      status,
      orgName: conn?.orgName ?? null,
      readOnly: conn?.readOnly ?? true,
      pushMode: (zoho?.value as { pushMode?: string } | null)?.pushMode === 'live' ? 'live' : 'dry_run',
      pausedAt: conn?.pausedAt?.toISOString() ?? null,
      lastSyncAt: conn?.lastSyncAt?.toISOString() ?? null,
    },
    mapping,
    log,
    waiting: { queued: n('queued') + n('waiting_undo'), errors: n('error'), paused: n('paused') },
    accountantEmail: money.value.accountantEmail ?? null,
    moneyVersion: money.version,
  }
}
