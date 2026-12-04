import { readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { classify } from './lib/public-paths'

/**
 * S37-T01: the proxy's public allow-list against the real route tree. Every `page.tsx` and `route.ts` under
 * `src/app` becomes a URL pattern (route groups, parallel slots and intercepting markers removed, `%5F` decoded),
 * is filled with sample params and classified as production would. The patterns in PUBLIC must classify public
 * and nothing else may: a new route fails here until it is either listed as public (and verifies its own caller)
 * or sits under a known signed-in root.
 */
const APP = join(import.meta.dir, 'app')
const PROD = { appEnv: 'production' }

/** Routes reachable without a session. Each verifies its caller itself (ADR-05). */
const PUBLIC = new Set([
  // Auth.js pages
  '/sign-in',
  '/sign-in/forgot',
  '/sign-in/invite/[token]',
  '/sign-in/reset/[token]',
  '/sign-in/two-factor',
  '/sign-in/two-factor/setup',
  // Client pages (signed document token; the share_link row decides)
  '/q/[token]',
  '/q/[token]/accept',
  '/q/[token]/changes',
  '/q/legacy/[code]',
  '/d/[token]',
  '/s/[token]',
  '/u/[token]',
  '/api/client/pdf/[token]',
  '/api/client/legacy/[code]/pdf',
  // Public APIs
  '/api/auth/[...nextauth]',
  '/api/files/[id]',
  '/api/gmail/push',
  '/api/inngest',
  '/api/webhooks/resend',
  '/api/zoho/webhook',
  '/api/health/live',
])

/** Top-level segments whose every route needs a session (or is the kit, closed in production). */
const SIGNED_IN_ROOTS = new Set([
  '',
  '_kit',
  'assistant',
  'callbacks',
  'clients',
  'documents',
  'enquiries',
  'history-import',
  'link-not-valid',
  'mail',
  'money',
  'notifications',
  'orders',
  'parts',
  'quotations',
  'reports',
  'review',
  'search',
  'settings',
  'setup',
  'suppliers',
  'tasks',
  'today',
  'welcome',
  'why',
  'api/assistant',
  'api/documents',
  'api/gmail/oauth',
  'api/health',
  'api/kit',
  'api/quotations',
  'api/records',
  'api/settings',
  'api/zoho/oauth',
])

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (name === 'page.tsx' || name === 'route.ts') out.push(p)
  }
  return out
}

function patternOf(file: string): string {
  const segments = relative(APP, file).split(sep).slice(0, -1)
  const kept = segments
    .map((s) => decodeURIComponent(s))
    .filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith('@'))
    .map((s) => s.replace(/^\(\.+\)/, ''))
  return '/' + kept.join('/')
}

function sample(pattern: string): string {
  return pattern
    .replace(/\[\[\.\.\.[^\]]+\]\]/g, 'x')
    .replace(/\[\.\.\.[^\]]+\]/g, 'a/b')
    .replace(/\[[^\]]+\]/g, 'sample-1')
}

function rootOf(pattern: string): string {
  const parts = pattern.split('/').filter(Boolean)
  if (parts[0] !== 'api') return parts[0] ?? ''
  for (let n = parts.length; n >= 2; n--) {
    const root = parts.slice(0, n).join('/')
    if (SIGNED_IN_ROOTS.has(root)) return root
  }
  return parts.slice(0, 2).join('/')
}

// Parallel-slot pages (`@drawer`) render inside another route's URL; they add no URL of their own.
const ROUTES = [
  ...new Set(
    walk(APP)
      .filter(
        (f) =>
          !relative(APP, f)
            .split(sep)
            .some((s) => s.startsWith('@'))
      )
      .map(patternOf)
  ),
].sort()

describe('proxy allow-list against the route tree', () => {
  it('finds the route tree', () => {
    expect(ROUTES.length).toBeGreaterThan(150)
  })

  it('every listed public pattern exists', () => {
    const missing = [...PUBLIC].filter((p) => !ROUTES.includes(p))
    expect(missing).toEqual([])
  })

  for (const route of ROUTES) {
    it(`${route} is classified`, () => {
      const kind = classify(sample(route), PROD)
      const isPublic = kind === 'public-page' || kind === 'public-api' || kind === 'static'
      if (PUBLIC.has(route)) {
        expect(isPublic, `${route} should be public`).toBe(true)
        return
      }
      expect(SIGNED_IN_ROOTS.has(rootOf(route)), `${route} is a new root: classify it here`).toBe(
        true
      )
      expect(isPublic, `${route} must need a session`).toBe(false)
    })
  }

  it('the kit, /api/health and a file without a token stay closed in production', () => {
    expect(classify('/_kit/templates', PROD)).toBe('protected-page')
    expect(classify('/api/kit/documents/oa/pdf', PROD)).toBe('protected-api')
    expect(classify('/api/health', PROD)).toBe('protected-api')
    expect(classify('/api/zoho/webhook', PROD)).toBe('public-api')
    expect(classify('/api/zoho/webhookx', PROD)).toBe('protected-api')
    // The Sentry tunnel (next.config tunnelRoute) is a rewrite, not a route file.
    expect(classify('/monitoring', PROD)).toBe('public-api')
    expect(classify('/monitoring/x', PROD)).toBe('protected-page')
  })
})
