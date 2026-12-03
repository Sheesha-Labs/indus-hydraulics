import 'server-only'
import { opsDb } from '@indus/ops-db'
import { additionalData, openText, seal } from '../../lib/crypto'

/**
 * Zoho tokens at rest (S20-T01, §1.3 of 08-map-integrations). One sealed JSON value in
 * integration_connection.tokensEnc: the refresh token, the current access token and its expiry. AES-256-GCM with
 * the rotating key ring and the additional data `zoho_books:zoho_books`, so the ciphertext cannot be moved to
 * another row or field. Tokens are never logged, never returned to the browser.
 */
export const ZOHO_AAD = additionalData('zoho_books', 'zoho_books')

export interface ZohoTokens {
  refresh: string
  access: string | null
  /** epoch ms */
  accessExpiresAt: number | null
}

export function sealTokens(t: ZohoTokens): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Buffer.from(seal(JSON.stringify(t), ZOHO_AAD), 'utf8'))
}

export function openTokens(bytes: Uint8Array | null | undefined): ZohoTokens | null {
  if (!bytes?.length) return null
  const raw = JSON.parse(
    openText(Buffer.from(bytes).toString('utf8'), ZOHO_AAD)
  ) as Partial<ZohoTokens>
  if (typeof raw.refresh !== 'string' || !raw.refresh) return null
  return {
    refresh: raw.refresh,
    access: typeof raw.access === 'string' ? raw.access : null,
    accessExpiresAt: typeof raw.accessExpiresAt === 'number' ? raw.accessExpiresAt : null,
  }
}

/** The connection row the client needs. */
export async function loadZohoConnection() {
  return opsDb.integrationConnection.findUnique({
    where: { provider: 'zoho_books' },
    select: {
      status: true,
      tokensEnc: true,
      externalOrg: true,
      orgName: true,
      apiDomain: true,
      accountsServer: true,
      dataCentre: true,
      readOnly: true,
      scopes: true,
      cursor: true,
      updatedAt: true,
      connectedAt: true,
      lastSyncAt: true,
      lastError: true,
    },
  })
}
export type ZohoConnectionRow = NonNullable<Awaited<ReturnType<typeof loadZohoConnection>>>
