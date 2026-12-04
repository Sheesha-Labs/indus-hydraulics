/**
 * Sentry never receives mail bodies, request bodies, cookies or credentials
 * (ADR-24). Applied as beforeSend in every runtime.
 */
const SCRUB_KEYS = new Set([
  'body',
  'html',
  'text',
  'raw',
  'bodyhtml',
  'bodytext',
  'password',
  'totp',
  'token',
])

type Breadcrumb = { message?: string | undefined; data?: Record<string, unknown> | undefined }
type Scrubbable = {
  request?: { data?: unknown; cookies?: unknown; headers?: Record<string, string> } | undefined
  extra?: Record<string, unknown> | undefined
  contexts?: Record<string, unknown> | undefined
  message?: string | undefined
  breadcrumbs?: Breadcrumb[] | undefined
  exception?: { values?: Array<{ type?: string; value?: string }> } | undefined
  fingerprint?: string[] | undefined
  tags?: Record<string, unknown> | undefined
}

// S37-T07: an email address never reaches Sentry, wherever it appears in a string.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const redact = (s: string): string => s.replace(EMAIL, '[email]')

/** Pool exhaustion (Prisma P2024, Supavisor EMAXCONN) is one incident: one fingerprint, one issue. */
const POOL = /P2024|EMAXCONN|Timed out fetching a new connection|max client connections/i

function strip(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map((v) => strip(v, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SCRUB_KEYS.has(k.toLowerCase())) continue
    out[k] = typeof v === 'string' ? redact(v) : strip(v, depth + 1)
  }
  return out
}

export function scrubEvent<E extends Scrubbable>(event: E): E {
  if (event.request) {
    delete event.request.data
    delete event.request.cookies
    if (event.request.headers) {
      for (const name of Object.keys(event.request.headers)) {
        if (['cookie', 'authorization'].includes(name.toLowerCase()))
          delete event.request.headers[name]
      }
    }
  }
  if (event.extra) event.extra = strip(event.extra) as Record<string, unknown>
  if (event.contexts) event.contexts = strip(event.contexts) as Record<string, unknown>
  if (event.message) event.message = redact(event.message)
  for (const v of event.exception?.values ?? []) if (v.value) v.value = redact(v.value)
  if (event.breadcrumbs)
    event.breadcrumbs = event.breadcrumbs.map((b) => ({
      ...b,
      ...(b.message ? { message: redact(b.message) } : {}),
      ...(b.data ? { data: strip(b.data) as Record<string, unknown> } : {}),
    }))
  const text = [
    event.message ?? '',
    ...(event.exception?.values ?? []).map((v) => `${v.type ?? ''} ${v.value ?? ''}`),
  ].join(' ')
  if (POOL.test(text)) {
    event.fingerprint = ['db-pool-exhausted']
    event.tags = { ...(event.tags ?? {}), fingerprint: 'db-pool-exhausted' }
  }
  return event
}
