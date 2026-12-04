import { NextResponse, type NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'
import { opsCookieNames, secureCookiesEnabled } from './lib/auth-cookies'
import { classify, docsHostRefuses, isClientPage } from './lib/public-paths'
import { safeNextPath } from './lib/safe-next-path'
import { isSessionRevoked } from './lib/session-revocation'
import { buildHeaders, newNonce, SENTRY_TUNNEL, sentryTunnelAllowed } from './lib/security-headers'
import { clientLinkRefused } from './lib/client-link-gate'

/**
 * Default-deny proxy for both Ops surfaces (ADR-05, §2.4).
 *
 * Every path is protected unless lib/public-paths lists it, and each public route
 * verifies its own caller. Public routes never touch the database from here. A
 * protected request needs a verified Ops session token: cookie presence proves
 * nothing, so the JWT is decoded and its `kind` must be 'ops'.
 */
const SECURE = secureCookiesEnabled()
const SESSION_COOKIE = opsCookieNames(SECURE).session

type SessionState = 'ok' | 'none' | 'revoked'

/**
 * A verified Ops token whose `sid` is not revoked. Revocation is read from a 60 s in-memory set
 * (lib/session-revocation.ts): never one query per request. requireOpsUser re-checks the row on every
 * page and action, so a revocation the cache has not seen yet is still refused there.
 */
async function sessionState(request: NextRequest): Promise<SessionState> {
  const secret = process.env.OPS_AUTH_SECRET
  if (!secret) return 'none'
  const token = await getToken({
    req: request,
    secret,
    cookieName: SESSION_COOKIE,
    // Must equal cookieName: Auth.js uses the cookie name as the HKDF salt.
    salt: SESSION_COOKIE,
    secureCookie: SECURE,
  })
  if (!token?.sub || token.kind !== 'ops' || typeof token.sid !== 'string') return 'none'
  return (await isSessionRevoked(token.sid)) ? 'revoked' : 'ok'
}

function clearSessionCookie(res: NextResponse): NextResponse {
  res.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: SECURE,
    maxAge: 0,
  })
  return res
}

/**
 * Send a protected page request to sign-in. A Server Action POST (it carries `Next-Action`) is not
 * given a 307: fetch follows it, POSTs to /sign-in and hands the action reducer an HTML page, which
 * the client reports as "An unexpected response" and the error boundary shows "Couldn't load this
 * page". Instead it gets the empty `x-action-redirect` reply Next uses for an action redirect, and the
 * client does a full navigation to sign-in, where "Session ended" explains what happened (2026-11-24).
 */
function toSignIn(request: NextRequest, url: URL): NextResponse {
  if (request.method === 'POST' && request.headers.has('next-action')) {
    return new NextResponse(null, {
      status: 200,
      headers: {
        'content-type': 'text/plain',
        'x-action-redirect': `${url.pathname}${url.search};replace`,
      },
    })
  }
  return NextResponse.redirect(url, 307)
}

export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  const kind = classify(pathname, { appEnv: process.env.APP_ENV, opsKit: process.env.OPS_KIT })
  const n = newNonce()
  const headers = buildHeaders({
    nonce: n,
    kind: isClientPage(pathname) ? 'client' : 'console',
    env: {
      supabaseUrl: process.env.SUPABASE_URL,
      sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
      dev: process.env.NODE_ENV === 'development',
    },
  })
  const done = (res: NextResponse) => {
    for (const [name, value] of Object.entries(headers)) res.headers.set(name, value)
    return res
  }

  // D14: on the neutral docs host (when set) only client pages and assets exist; never a sign-in redirect there.
  if (docsHostRefuses(request.headers.get('host'), pathname, process.env.OPS_DOCS_HOST)) {
    return done(
      new NextResponse('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })
    )
  }

  // S37-T01: the Sentry tunnel forwards only to this app's own Sentry project. The SDK's rewrite would relay to any
  // org and project named in the query; anything that is not ours (or no DSN at all) is a 404.
  if (pathname === SENTRY_TUNNEL || pathname === `${SENTRY_TUNNEL}/`) {
    if (!sentryTunnelAllowed(request.nextUrl.searchParams, process.env.NEXT_PUBLIC_SENTRY_DSN)) {
      return done(new NextResponse(null, { status: 404 }))
    }
  }

  // S18-T05: a client link whose token is malformed or not signed by Ops is a 404 with the "not valid" page.
  if (
    kind === 'public-page' &&
    clientLinkRefused(pathname, {
      current: process.env.OPS_DOC_TOKEN_SECRET,
      previous: process.env.OPS_DOC_TOKEN_SECRET_PREVIOUS,
    })
  ) {
    const requestHeaders = new Headers(request.headers)
    requestHeaders.set('x-nonce', n)
    requestHeaders.set('Content-Security-Policy', headers['Content-Security-Policy']!)
    return done(
      NextResponse.rewrite(new URL('/link-not-valid', request.url), {
        status: 404,
        request: { headers: requestHeaders },
      })
    )
  }

  const isProtected = kind === 'protected-page' || kind === 'protected-api'
  const state = isProtected ? await sessionState(request) : 'ok'
  if (state === 'revoked') {
    // Signed out from Devices (or by the Owner): say so, and drop the cookie that no longer works.
    if (kind === 'protected-api') {
      return done(
        clearSessionCookie(NextResponse.json({ error: 'Sign in required' }, { status: 401 }))
      )
    }
    const url = new URL('/sign-in', request.url)
    url.searchParams.set('reason', 'session_revoked')
    return done(clearSessionCookie(toSignIn(request, url)))
  }
  if (state === 'none') {
    if (kind === 'protected-api') {
      return done(NextResponse.json({ error: 'Sign in required' }, { status: 401 }))
    }
    const url = new URL('/sign-in', request.url)
    const next = safeNextPath(pathname + search)
    // A session cookie that no longer verifies is a session that ended (8 hours, board 77 "Session
    // ended"). Say so once: the stale cookie is cleared with the redirect.
    if (next && next !== '/') url.searchParams.set('next', next)
    const stale = request.cookies.has(SESSION_COOKIE)
    if (stale) url.searchParams.set('reason', 'session_ended')
    const res = toSignIn(request, url)
    return done(stale ? clearSessionCookie(res) : res)
  }

  // Next.js reads the nonce from the request's CSP header and applies it to the
  // scripts it renders; pages can read x-nonce for their own.
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', n)
  requestHeaders.set('Content-Security-Policy', headers['Content-Security-Policy']!)
  return done(NextResponse.next({ request: { headers: requestHeaders } }))
}

export const config = {
  // Only static assets skip the proxy. API routes are NOT exempted here: the
  // allowlist in lib/public-paths decides, path by path.
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
