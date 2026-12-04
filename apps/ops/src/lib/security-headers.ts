/**
 * Response headers for every Ops response (§2.4, ADR-05, ADR-16).
 *
 * Console pages get a nonce CSP with 'strict-dynamic'; Next.js reads the nonce
 * from the request's Content-Security-Policy header and stamps it on its own
 * scripts. Client document pages (/q, /d, /s, /u) reach Supabase from the browser only to PUT an upload to a
 * signed single-object URL (S18), never send a referrer and are never cached.
 */
export type HeaderKind = 'console' | 'client'

export type HeaderEnv = {
  supabaseUrl?: string | undefined
  sentryDsn?: string | undefined
  dev?: boolean | undefined
}

function origin(url: string | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

/**
 * S37-T01: where the browser sends CSP violation reports: Sentry's security endpoint for the public DSN
 * (https://key@o123.ingest.sentry.io/456 → https://o123.ingest.sentry.io/api/456/security/?sentry_key=key).
 * A report is sent by the browser itself, outside connect-src, so no Sentry host is allowed to page scripts;
 * the SDK's own events go through the same-origin tunnel (SENTRY_TUNNEL).
 */
export function cspReportUrl(dsn: string | undefined): string | null {
  if (!dsn) return null
  try {
    const u = new URL(dsn)
    const project = u.pathname.replace(/^\/+|\/+$/g, '')
    if (!u.username || !/^\d+$/.test(project)) return null
    return `${u.protocol}//${u.host}/api/${project}/security/?sentry_key=${u.username}`
  } catch {
    return null
  }
}

/** The SDK posts its events here on our own origin (next.config tunnelRoute); the proxy lets it through. */
export const SENTRY_TUNNEL = '/monitoring'

/**
 * A tunnel request is ours only when its `o` (org id), `p` (project id) and optional `r` (region) query values are
 * the ones in this app's DSN (https://key@o<org>.ingest[.<region>].sentry.io/<project>).
 */
export function sentryTunnelAllowed(query: URLSearchParams, dsn: string | undefined): boolean {
  if (!dsn) return false
  try {
    const u = new URL(dsn)
    const m = /^o(\d+)\.ingest(?:\.([a-z]{2}))?\.sentry\.io$/.exec(u.hostname)
    const project = u.pathname.replace(/^\/+|\/+$/g, '')
    if (!m) return false
    return (
      query.get('o') === m[1] &&
      query.get('p') === project &&
      (query.get('r') ?? null) === (m[2] ?? null)
    )
  } catch {
    return false
  }
}

/** 128 random bits, base64: a fresh CSP nonce per request. */
export function newNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return btoa(String.fromCharCode(...bytes))
}

export function buildCsp(nonce: string, kind: HeaderKind, env: HeaderEnv = {}): string {
  const supabase = origin(env.supabaseUrl)
  const script = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"]
  // React Refresh evaluates code in development only.
  if (env.dev) script.push("'unsafe-eval'")
  const img = ["'self'", 'data:', 'blob:', ...(supabase ? [supabase] : [])]
  // Both surfaces upload straight to Storage through a signed, single-object upload URL: a client page's PO or
  // payment advice (S18) and a supplier's documents on /u (S10) are up to 20 MB, over Vercel's 4.5 MB function
  // body limit, so they cannot pass through a route. No key reaches the browser; the URL names one object.
  const connect = ["'self'", ...(supabase ? [supabase] : [])]
  // Only the console posts a form off-origin: Auth.js's Google sign-in. Client pages post to themselves only.
  // (Zoho's consent page is a navigation, window.location, which form-action does not govern.)
  const formAction = kind === 'console' ? "'self' https://accounts.google.com" : "'self'"
  const report = cspReportUrl(env.sentryDsn)
  return [
    "default-src 'self'",
    `script-src ${script.join(' ')}`,
    `style-src 'self' 'nonce-${nonce}'`,
    `img-src ${img.join(' ')}`,
    `connect-src ${connect.join(' ')}`,
    "font-src 'self'",
    "frame-src 'self' blob:",
    // S30-T02: the push service worker and the manifest, same origin only.
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    `form-action ${formAction}`,
    "object-src 'none'",
    ...(env.dev ? [] : ['upgrade-insecure-requests']),
    ...(report ? ['report-to csp'] : []),
  ].join('; ')
}

export function buildHeaders({
  nonce,
  kind,
  env = {},
}: {
  nonce: string
  kind: HeaderKind
  env?: HeaderEnv
}): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Security-Policy': buildCsp(nonce, kind, env),
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': kind === 'client' ? 'no-referrer' : 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet',
  }
  const report = cspReportUrl(env.sentryDsn)
  if (report) headers['Reporting-Endpoints'] = `csp="${report}"`
  if (kind === 'client') headers['Cache-Control'] = 'private, no-store'
  return headers
}
