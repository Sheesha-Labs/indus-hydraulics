/**
 * Zoho data centres (S20-T01, 08-map-integrations §4.1). Nothing downstream hard-codes a region: consent starts
 * at the global accounts host, Zoho's multi-DC callback says where the organisation lives (`location`,
 * `accounts-server`) and the token response carries `api_domain`. All three are stored on the connection and
 * every later call is built from them. This file is the only place a Zoho host is written down.
 */
export const ZOHO_CONSENT_URL = 'https://accounts.zoho.com/oauth/v2/auth'

/** An accounts host Zoho may send us to: https://accounts.zoho.<tld> (com, eu, in, com.au, jp, ca, sa, ae, …). */
const ACCOUNTS_HOST = /^https:\/\/accounts\.zoho\.[a-z]{2,3}(\.[a-z]{2})?$/
/** An API domain from the token response: https://www.zohoapis.<tld>. */
const API_DOMAIN = /^https:\/\/www\.zohoapis\.[a-z]{2,3}(\.[a-z]{2})?$/

export interface ZohoDc {
  /** Zoho's own short code from `location` (us, eu, in, au, jp, ca, sa, ae …). */
  dataCentre: string
  accountsServer: string
}

/** Where to exchange the code, from the callback's parameters. Refuses any host that is not a Zoho accounts host. */
export function dcFromCallback(params: {
  location?: string | null | undefined
  accountsServer?: string | null | undefined
}): ZohoDc | null {
  const accountsServer = params.accountsServer?.trim().replace(/\/$/, '').toLowerCase() ?? ''
  if (!ACCOUNTS_HOST.test(accountsServer)) return null
  const location = params.location?.trim().toLowerCase()
  const dataCentre =
    location && /^[a-z]{2,4}$/.test(location)
      ? location
      : accountsServer.replace(/^https:\/\/accounts\.zoho\./, '')
  return { dataCentre, accountsServer }
}

/** The API domain from the token response, or null when it is not a Zoho API host. */
export function apiDomainFrom(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const v = value.trim().replace(/\/$/, '').toLowerCase()
  return API_DOMAIN.test(v) ? v : null
}

export const zohoTokenUrl = (accountsServer: string) => `${accountsServer}/oauth/v2/token`
export const zohoRevokeUrl = (accountsServer: string) => `${accountsServer}/oauth/v2/token/revoke`

/** The Books API base for a connection. */
export function zohoApiBase(conn: { apiDomain: string | null }): string {
  const domain = apiDomainFrom(conn.apiDomain)
  if (!domain) throw new Error('Zoho connection has no API domain')
  return `${domain}/books/v3`
}
