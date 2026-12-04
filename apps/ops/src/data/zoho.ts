import 'server-only'
import { opsDb } from '@indus/ops-db'
import type { OpsUser } from '../lib/access-core'
import { zohoClientConfig } from '../server/zoho/oauth'

/**
 * The Zoho Books card on Settings › Integrations (S20-T01, board 218 slot, board 116 copy). Two queries: the
 * connection row and the last pushes. Never a token. Push payloads are shown to the Owner only.
 */
export type ZohoCardData = {
  configured: boolean
  status: 'not_connected' | 'connected' | 'disconnected' | 'error' | 'paused'
  readOnly: boolean
  dataCentre: string | null
  orgName: string | null
  pinned: boolean
  organisations: Array<{ id: string; name: string }>
  connectedAt: string | null
  lastSyncAt: string | null
  lastError: string | null
  pushMode: 'dry_run' | 'live'
  /** S21-T03: the settings row's version (for the push-mode switch) and the manual-numbering confirmation. */
  settingVersion: number
  estimateNumberingManualAt: string | null
  isOwner: boolean
  recent: Array<{
    id: string
    at: string
    object: string
    status: string
    summary: string
    payload: string | null
  }>
}

export async function getZohoCard(user: OpsUser): Promise<ZohoCardData> {
  const [conn, recent, setting] = await Promise.all([
    opsDb.integrationConnection.findUnique({
      where: { provider: 'zoho_books' },
      select: {
        status: true,
        readOnly: true,
        dataCentre: true,
        orgName: true,
        externalOrg: true,
        cursor: true,
        connectedAt: true,
        lastSyncAt: true,
        lastError: true,
      },
    }),
    opsDb.zohoSyncLog.findMany({
      where: { direction: 'push' },
      orderBy: { at: 'desc' },
      take: 6,
      select: { id: true, at: true, object: true, status: true, summary: true, payload: true },
    }),
    opsDb.settingsEntry.findUnique({ where: { key: 'zoho' }, select: { value: true, version: true } }),
  ])
  const isOwner = user.role === 'owner'
  const orgs = ((conn?.cursor as { organisations?: unknown } | null)?.organisations ?? []) as Array<{
    id: string
    name: string
  }>
  return {
    configured: zohoClientConfig() !== null,
    // S36: degraded (rate-limited) is still connected here; the system banner says it is slower.
    status: conn?.status === 'degraded' ? 'connected' : (conn?.status ?? 'not_connected'),
    readOnly: conn?.readOnly ?? true,
    dataCentre: conn?.dataCentre ?? null,
    orgName: conn?.orgName ?? null,
    pinned: !!conn?.externalOrg,
    organisations: isOwner ? orgs.filter((o) => o && typeof o.id === 'string').slice(0, 20) : [],
    connectedAt: conn?.connectedAt?.toISOString() ?? null,
    lastSyncAt: conn?.lastSyncAt?.toISOString() ?? null,
    lastError: conn?.lastError ?? null,
    pushMode: (setting?.value as { pushMode?: string } | null)?.pushMode === 'live' ? 'live' : 'dry_run',
    settingVersion: setting?.version ?? 0,
    estimateNumberingManualAt:
      (setting?.value as { estimateNumberingManualAt?: string | null } | null)?.estimateNumberingManualAt ?? null,
    isOwner,
    recent: recent.map((r) => ({
      id: r.id,
      at: r.at.toISOString(),
      object: r.object,
      status: r.status,
      summary: r.summary,
      payload: isOwner && r.payload ? JSON.stringify(r.payload, null, 2) : null,
    })),
  }
}
