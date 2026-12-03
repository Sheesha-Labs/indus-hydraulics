import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import { parseIndusQ } from '@indus/ops-core'
import type { OpsUser } from '../../lib/access-core'
import { SafeError } from '../../lib/safe-message'
import { getSetting } from '../settings/get'
import { updateSetting } from '../settings/update'
import { zohoRevokeUrl } from './dc'
import { openTokens } from './tokens'

/**
 * The Owner's Zoho settings operations (S20-T01), called by the Settings › Integrations actions: pin the
 * organisation (inside the action's transaction), disconnect (best-effort revoke, the sealed token dropped either
 * way), and find the record a dry-run push is for.
 */
export async function pinZohoOrganisation(
  tx: Prisma.TransactionClient,
  organizationId: string
): Promise<{ id: string; name: string }> {
  const conn = await tx.integrationConnection.findUnique({
    where: { provider: 'zoho_books' },
    select: { status: true, cursor: true },
  })
  if (conn?.status !== 'connected') throw new SafeError('Connect Zoho Books first.')
  const orgs =
    (conn.cursor as { organisations?: Array<{ id: string; name: string }> }).organisations ?? []
  const found = orgs.find((o) => o.id === organizationId)
  if (!found) throw new SafeError('That organisation is not on the connected Zoho account.')
  await tx.integrationConnection.update({
    where: { provider: 'zoho_books' },
    data: { externalOrg: found.id, orgName: found.name },
  })
  return found
}

export async function disconnectZoho(fetchImpl: typeof fetch = fetch): Promise<void> {
  const conn = await opsDb.integrationConnection.findUnique({
    where: { provider: 'zoho_books' },
    select: { tokensEnc: true, accountsServer: true },
  })
  const tokens = openTokens(conn?.tokensEnc)
  if (tokens && conn?.accountsServer) {
    await fetchImpl(
      `${zohoRevokeUrl(conn.accountsServer)}?token=${encodeURIComponent(tokens.refresh)}`,
      {
        method: 'POST',
        signal: AbortSignal.timeout(10_000),
      }
    ).catch(() => undefined)
  }
  await opsDb.integrationConnection.updateMany({
    where: { provider: 'zoho_books' },
    data: { status: 'disconnected', tokensEnc: null, lastError: null },
  })
}

/** The quotation (by INDUS/Q number) or company (by exact name) a dry-run push is for. */
export async function findPushTarget(type: 'estimate' | 'contact', ref: string): Promise<string> {
  if (type === 'estimate') {
    const n = parseIndusQ(ref)
    if (!n) throw new SafeError('Give an INDUS/Q quotation number.')
    const q = await opsDb.quotation.findFirst({
      where: { number: n.canonical },
      select: { id: true },
    })
    if (!q) throw new SafeError(`No quotation ${n.canonical}.`)
    return q.id
  }
  const hits = await opsDb.company.findMany({
    where: { name: { equals: ref.trim(), mode: 'insensitive' }, mergedIntoId: null },
    select: { id: true },
    take: 2,
  })
  if (hits.length !== 1)
    throw new SafeError(
      hits.length
        ? 'Two companies have that name; open the company instead.'
        : 'No company with that name.'
    )
  return hits[0]!.id
}

/**
 * S21-T03: the Owner switches Zoho pushes between dry run and live (a settings row, not a deploy). Live needs a
 * connection with write access and the Owner's confirmation that Zoho's own estimate numbering is manual, so Zoho
 * never issues an INDUS/Q itself.
 */
export async function setZohoPushMode(
  user: OpsUser,
  input: { mode: 'dry_run' | 'live'; manualNumbering: boolean; version: number },
  now = new Date()
): Promise<{ mode: 'dry_run' | 'live' }> {
  if (user.role !== 'owner')
    throw new SafeError('Only the Owner changes how Operations writes to Zoho.')
  const current = await getSetting('zoho')
  if (input.mode === 'live') {
    const conn = await opsDb.integrationConnection.findUnique({
      where: { provider: 'zoho_books' },
      select: { status: true, readOnly: true, externalOrg: true },
    })
    if (conn?.status !== 'connected' || !conn.externalOrg)
      throw new SafeError('Connect Zoho Books and pick the organisation first.')
    if (conn.readOnly)
      throw new SafeError('Allow Operations to create estimates and contacts in Zoho first.')
    if (!input.manualNumbering && !current.estimateNumberingManualAt)
      throw new SafeError('Confirm that Zoho’s estimate numbering is set to manual first.')
  }
  await updateSetting(
    'zoho',
    {
      ...current,
      pushMode: input.mode,
      estimateNumberingManualAt: input.manualNumbering
        ? (current.estimateNumberingManualAt ?? now.toISOString())
        : (current.estimateNumberingManualAt ?? null),
    },
    input.version,
    user
  )
  return { mode: input.mode }
}
