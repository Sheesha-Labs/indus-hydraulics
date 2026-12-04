import 'server-only'
import { randomBytes } from 'node:crypto'
import { opsDb, type Prisma } from '@indus/ops-db'
import { env } from '../../lib/env'
import { additionalData, seal, sha256Hex, signState, verifyState } from '../../lib/crypto'
import type { OpsUser } from '../../lib/access-core'
import { apiDomainFrom, dcFromCallback, ZOHO_CONSENT_URL, zohoTokenUrl } from './dc'
import { sealTokens } from './tokens'
import type { ZohoMode } from './types'

/**
 * Zoho consent (S20-T01, 08-map-integrations §4.1, ADR-17). Server-based client, `access_type=offline`,
 * `prompt=consent`, a signed single-use state stored hashed in oauth_state (provider 'zoho', 10 minutes).
 * Read-only first (history import); write scopes are asked for when Money is switched on (S21).
 *
 * Scope names follow Zoho's `ZohoBooks.<module>.<OPERATION>` form. Confirm them on Zoho's OAuth scope page
 * before the first production consent; this constant is the one place to correct them.
 */
export const ZOHO_SCOPES: Record<ZohoMode, readonly string[]> = {
  read_only: [
    'ZohoBooks.contacts.READ',
    'ZohoBooks.estimates.READ',
    'ZohoBooks.invoices.READ',
    'ZohoBooks.customerpayments.READ',
    'ZohoBooks.settings.READ',
  ],
  write: [
    'ZohoBooks.contacts.READ',
    'ZohoBooks.estimates.READ',
    'ZohoBooks.invoices.READ',
    'ZohoBooks.customerpayments.READ',
    'ZohoBooks.settings.READ',
    'ZohoBooks.contacts.CREATE',
    'ZohoBooks.contacts.UPDATE',
    'ZohoBooks.estimates.CREATE',
    'ZohoBooks.estimates.UPDATE',
    // S26-T03 / S27: tax invoices and credit notes (drafts, marked sent, write-off), bank charges on a customer
    // payment, and supplier bills read for order costs. The invoices gate (setting invoices.zohoScopes) checks the
    // first two are granted.
    'ZohoBooks.invoices.ALL',
    'ZohoBooks.creditnotes.ALL',
    'ZohoBooks.customerpayments.UPDATE',
    'ZohoBooks.bills.READ',
  ],
}

const STATE_TTL_MS = 10 * 60 * 1000
/** oauth_state needs a mailbox role and address; Zoho rows carry this fixed marker instead. */
const MARKER = { role: 'read_only' as const, address: 'zoho_books' }

export type ZohoClientConfig = { clientId: string; clientSecret: string; redirectUri: string }

export function zohoClientConfig(): ZohoClientConfig | null {
  const e = env()
  const base = e.NEXT_PUBLIC_OPS_BASE_URL?.replace(/\/$/, '')
  if (!e.ZOHO_CLIENT_ID || !e.ZOHO_CLIENT_SECRET || !base) return null
  return {
    clientId: e.ZOHO_CLIENT_ID,
    clientSecret: e.ZOHO_CLIENT_SECRET,
    redirectUri: `${base}/api/zoho/oauth/callback`,
  }
}

export type StartZoho =
  { ok: true; url: string } | { ok: false; reason: 'not_configured' | 'not_allowed' }

export async function startZohoConnect(input: {
  user: OpsUser
  mode: ZohoMode
}): Promise<StartZoho> {
  if (input.user.role !== 'owner') return { ok: false, reason: 'not_allowed' }
  const config = zohoClientConfig()
  if (!config || !env().OPS_STATE_SECRET) return { ok: false, reason: 'not_configured' }
  const nonce = randomBytes(32).toString('base64url')
  const nonceHash = sha256Hex(nonce)
  await opsDb.oauthState.create({
    data: {
      nonceHash,
      userId: input.user.id,
      role: MARKER.role,
      address: MARKER.address,
      // Zoho's server-based flow uses the client secret, not PKCE; the column still holds a sealed marker.
      codeVerifierEnc: seal('zoho', additionalData('oauth-pkce', nonceHash)),
      returnTo: 'settings',
      provider: 'zoho',
      mode: input.mode,
      expiresAt: new Date(Date.now() + STATE_TTL_MS),
    },
  })
  const url = new URL(ZOHO_CONSENT_URL)
  const params: Record<string, string> = {
    response_type: 'code',
    client_id: config.clientId,
    scope: ZOHO_SCOPES[input.mode].join(','),
    redirect_uri: config.redirectUri,
    access_type: 'offline',
    prompt: 'consent',
    state: signState({ n: nonce, u: input.user.id, p: 'zoho' }),
  }
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  return { ok: true, url: url.toString() }
}

export type ZohoConnectOutcome =
  'pick_org' | 'connected' | 'denied' | 'expired' | 'not_configured' | 'error'

type Fetch = typeof fetch

export interface ZohoTokenResponse {
  access_token?: string
  refresh_token?: string
  api_domain?: string
  expires_in?: number
  error?: string
}

/** POST a form to a Zoho token endpoint. Zoho answers 200 with `error` for a bad code, so both are checked. */
export async function zohoTokenPost(
  url: string,
  body: Record<string, string>,
  fetchImpl: Fetch = fetch
): Promise<ZohoTokenResponse> {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(15_000),
  })
  const json = (await res.json().catch(() => ({}))) as ZohoTokenResponse
  if (!res.ok && !json.error) json.error = `http_${res.status}`
  return json
}

/**
 * The callback's work. Claims the state once, exchanges the code at the data centre Zoho named, stores the
 * sealed tokens with the DC and API domain, then lists the organisations so the Owner can pin one.
 */
export async function finishZohoConnect(
  params: {
    code?: string | null
    state?: string | null
    error?: string | null
    location?: string | null
    accountsServer?: string | null
  },
  sessionUserId: string | null,
  deps: {
    fetch?: Fetch
    listOrganisations?: () => Promise<Array<{ id: string; name: string }>>
  } = {}
): Promise<ZohoConnectOutcome> {
  const payload = params.state
    ? verifyState<{ n?: unknown; u?: unknown; p?: unknown }>(params.state)
    : null
  if (!payload || typeof payload.n !== 'string' || payload.p !== 'zoho') return 'expired'
  if (!sessionUserId || payload.u !== sessionUserId) return 'expired'
  const claimed = await opsDb.oauthState.updateManyAndReturn({
    where: {
      nonceHash: sha256Hex(payload.n),
      userId: sessionUserId,
      provider: 'zoho',
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    data: { usedAt: new Date() },
  })
  const row = claimed[0]
  if (!row) return 'expired'
  if (params.error) return 'denied'
  if (!params.code) return 'error'
  const config = zohoClientConfig()
  if (!config) return 'not_configured'
  const dc = dcFromCallback({ location: params.location, accountsServer: params.accountsServer })
  if (!dc) return 'error'

  const tokens = await zohoTokenPost(
    zohoTokenUrl(dc.accountsServer),
    {
      grant_type: 'authorization_code',
      code: params.code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
    },
    deps.fetch
  ).catch(() => ({ error: 'network' }) as ZohoTokenResponse)
  const apiDomain = apiDomainFrom(tokens.api_domain)
  if (tokens.error || !tokens.refresh_token || !tokens.access_token || !apiDomain) return 'error'

  const mode = row.mode === 'write' ? 'write' : 'read_only'
  const data: Prisma.IntegrationConnectionUncheckedCreateInput = {
    provider: 'zoho_books',
    status: 'connected',
    tokensEnc: sealTokens({
      refresh: tokens.refresh_token,
      access: tokens.access_token,
      accessExpiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
    }),
    apiDomain,
    accountsServer: dc.accountsServer,
    dataCentre: dc.dataCentre,
    scopes: [...ZOHO_SCOPES[mode]],
    readOnly: mode === 'read_only',
    connectedAt: new Date(),
    connectedById: sessionUserId,
    lastError: null,
    errorCount: 0,
  }
  // A reconnect to the same organisation keeps the pin; a first connect asks for one.
  const existing = await opsDb.integrationConnection.findUnique({
    where: { provider: 'zoho_books' },
    select: { externalOrg: true, cursor: true },
  })
  await opsDb.integrationConnection.upsert({
    where: { provider: 'zoho_books' },
    create: data,
    update: (({ provider: _provider, ...rest }) => rest)(data),
  })
  const list = deps.listOrganisations ?? (await import('./client')).listOrganisationsForPin
  const orgs = await list().catch(() => [])
  await opsDb.integrationConnection.update({
    where: { provider: 'zoho_books' },
    data: {
      cursor: {
        ...((existing?.cursor as Record<string, unknown> | null) ?? {}),
        organisations: orgs.slice(0, 20),
      },
    },
  })
  return existing?.externalOrg && orgs.some((o) => o.id === existing.externalOrg)
    ? 'connected'
    : 'pick_org'
}

export function zohoCallbackRedirect(outcome: ZohoConnectOutcome): string {
  return `/settings/integrations?zoho=${outcome === 'pick_org' ? 'pick-org' : outcome}`
}
