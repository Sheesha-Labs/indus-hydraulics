import 'server-only'
import { opsDb, type Prisma } from '@indus/ops-db'
import { parseIndusQ } from '@indus/ops-core'
import { SafeError } from '../../lib/safe-message'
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
