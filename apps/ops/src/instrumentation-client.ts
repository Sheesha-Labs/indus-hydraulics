import * as Sentry from '@sentry/nextjs'
import { captureRouterTransitionStart } from '@sentry/nextjs'
import { scrubEvent } from './lib/sentry-scrub'

// Indus Operations, browser. No Session Replay: it would record mail and prices.
// S37-T01: Next.js 16 loads browser instrumentation from this file only; the old sentry.client.config.ts was never
// loaded, so browser errors were not reported. Events go to our own origin (tunnelRoute in next.config.ts), so the
// CSP allows no Sentry host.
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: 0.1,
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 0,
  sendDefaultPii: false,
  debug: false,
  initialScope: { tags: { app: 'ops', runtime: 'client' } },
  beforeSend: (event) => scrubEvent(event),
})

// Navigation spans (the SDK asks for this hook in Next.js 16).
export const onRouterTransitionStart = captureRouterTransitionStart
