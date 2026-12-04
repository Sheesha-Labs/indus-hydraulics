/**
 * Which requests the proxy lets through without a session (ADR-05, §2.4).
 *
 * Default-deny: a path is public only if it matches an explicit allowlist entry,
 * and every public route verifies its own caller (a signed link token, a webhook
 * signature, the Pub/Sub JWT, Auth.js itself). The website's matcher-level `api`
 * exemption is what once produced the `/admin/api/auth` redirect loop, so nothing
 * here is exempted by the matcher except static assets.
 *
 * Matching is by path segment, never substring: `/sign-inx`, `/qa` and
 * `/api/inngestx` are protected.
 */
export type PathKind =
  'static' | 'public-page' | 'public-api' | 'kit' | 'protected-page' | 'protected-api'

export type PathEnv = { appEnv?: string | undefined; opsKit?: string | undefined }

/** Exact paths and segment prefixes, each a whole path or whole leading segments. */
const STATIC_PREFIXES = ['/_next/static', '/_next/image']
// S30-T02: the service worker, the manifest and its icon (static; Web Push and Add to Home Screen need them
// without a session).
const STATIC_EXACT = ['/favicon.ico', '/robots.txt', '/sw.js', '/manifest.webmanifest', '/icon.svg']
const PUBLIC_PAGE_PREFIXES = ['/sign-in', '/q', '/d', '/s', '/u']
const PUBLIC_API_PREFIXES = ['/api/auth', '/api/files', '/api/client']
const PUBLIC_API_EXACT = [
  '/api/inngest',
  '/api/gmail/push',
  '/api/webhooks/resend',
  // S27-T01: Zoho Books workflow webhooks; the route checks its own key and only enqueues.
  '/api/zoho/webhook',
  '/api/health/live',
  // S37-T01: the Sentry SDK tunnel (next.config tunnelRoute); it forwards only to the configured DSN's project.
  '/monitoring',
]

/**
 * Decode percent-escapes and resolve `.`/`..` segments the way a router would,
 * so `/q/..%2Ftoday` or `/sign-in/%2e%2e/today` cannot borrow a public prefix.
 */
export function normalisePath(raw: string): string {
  let decoded = raw
  for (let i = 0; i < 3; i++) {
    let next: string
    try {
      next = decodeURIComponent(decoded)
    } catch {
      break
    }
    if (next === decoded) break
    decoded = next
  }
  const out: string[] = []
  for (const segment of decoded.replace(/\\/g, '/').split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      out.pop()
      continue
    }
    out.push(segment)
  }
  return '/' + out.join('/')
}

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(prefix + '/')
}

export function classify(pathname: string, env: PathEnv = {}): PathKind {
  const path = normalisePath(pathname)

  if (STATIC_EXACT.includes(path)) return 'static'
  if (STATIC_PREFIXES.some((p) => matchesPrefix(path, p))) return 'static'

  if (matchesPrefix(path, '/_kit')) {
    const open = env.appEnv !== 'production' && env.opsKit === '1'
    return open ? 'kit' : 'protected-page'
  }
  // S11-T03: the kit's document PDFs. Route handlers live under api/ (route-tree rule), gated like /_kit.
  if (matchesPrefix(path, '/api/kit')) {
    const open = env.appEnv !== 'production' && env.opsKit === '1'
    return open ? 'kit' : 'protected-api'
  }

  if (PUBLIC_API_EXACT.includes(path)) return 'public-api'
  if (PUBLIC_API_PREFIXES.some((p) => matchesPrefix(path, p))) return 'public-api'
  if (PUBLIC_PAGE_PREFIXES.some((p) => matchesPrefix(path, p))) return 'public-page'

  return matchesPrefix(path, '/api') ? 'protected-api' : 'protected-page'
}

/** Client-facing document pages get their own, stricter header set (ADR-16). */
export function isClientPage(pathname: string): boolean {
  const path = normalisePath(pathname)
  return CLIENT_PREFIXES.some((p) => matchesPrefix(path, p))
}

/** S18: the client pages and their PDF route (`/api/client/pdf/<token>`), which verifies its own token. */
const CLIENT_PREFIXES = ['/q', '/d', '/s', '/u', '/api/client']

/**
 * D14 (S18-T01): when client pages are served on a neutral host (OPS_DOCS_HOST, e.g. docs.indushydraulics.com),
 * that host serves the client pages, their PDF routes and the static assets only. Every other path is a 404 there:
 * a console path on the docs host never redirects to sign-in, so the host never reveals the console exists. With
 * no docs host set, or on any other host, nothing changes.
 */
export function docsHostRefuses(
  host: string | null | undefined,
  pathname: string,
  docsHost: string | undefined
): boolean {
  if (!docsHost) return false
  const h = (host ?? '').toLowerCase().replace(/:\d+$/, '')
  if (h !== docsHost.toLowerCase()) return false
  const path = normalisePath(pathname)
  if (STATIC_EXACT.includes(path) || STATIC_PREFIXES.some((p) => matchesPrefix(path, p)))
    return false
  if (matchesPrefix(path, '/_next')) return false
  return !CLIENT_PREFIXES.some((p) => matchesPrefix(path, p))
}
