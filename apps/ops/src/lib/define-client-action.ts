import 'server-only'
import * as Sentry from '@sentry/nextjs'
import { headers } from 'next/headers'
import type { z } from 'zod'
import type { LinkPrefix, LinkState } from '@indus/ops-core'
import { hit } from '../server/access/rate-limit'
import { ipHash } from '../server/auth/session-store'
import { resolveToken, type Resolved } from '../server/documents/links'
import { getSetting } from '../server/settings/get'
import { clientIp } from './request-origin'
import { SafeError } from './safe-message'

/**
 * Public Server Actions of the client pages (S18-T03/T04/T05). NOT defineAction: there is no session, and none is
 * read. Every call re-verifies the token and the link's state (a regenerated, replaced, withdrawn or expired link
 * cannot accept, ask for changes or upload), applies the Postgres rate limits from `links.rate_limits` per link
 * and per hashed address, validates with Zod and returns a Result. Errors are logged server-side by name only;
 * the browser gets a sentence. Next's own Server Action origin check stays on.
 *
 * Abuse controls beyond the limits: a honeypot field (`website`, hidden from people) and a minimum of 1.5 s from
 * the form's render to its submit (`fillMs`, measured on the page itself so no clock is compared), as the
 * website's call-back form does.
 */
export type ClientResult<T> =
  { success: true; data: T } | { success: false; error: string; state?: LinkState | 'invalid' }

/** Which counter a call spends: a submission, an upload URL, a fresh-link request, or none (a step check). */
export type Limit = 'submit' | 'upload' | 'fresh' | 'none'

export interface ClientCallContext {
  link: Extract<Resolved, { link: unknown }>
  ipHash: string
  userAgent: string | null
}

const MIN_FILL_MS = 1_500

const STATE_SENTENCE: Partial<Record<LinkState | 'invalid', string>> = {
  expired: 'This link has expired. Ask Indus for a fresh link.',
  regenerated: 'This link has expired. Ask Indus for a fresh link.',
  replaced: 'This quotation was replaced by a newer revision.',
  withdrawn: 'This document is no longer available. Please contact Indus.',
  invalid: 'This link is not valid.',
}

export function defineClientAction<S extends z.ZodType<{ token: string }>, T>(def: {
  name: string
  schema: S
  prefix: LinkPrefix | readonly LinkPrefix[]
  /** States the call may run in; default a live link (active, or generating while the PDF renders). */
  states?: readonly LinkState[]
  limit: Limit
  /** Check the honeypot and the 1.5 s minimum (form submissions; not upload-URL requests). */
  humanCheck?: boolean
  handler: (input: z.output<S>, ctx: ClientCallContext) => Promise<T>
}): (raw: z.input<S>) => Promise<ClientResult<T>> {
  const allowed = def.states ?? (['active', 'generating'] as const)
  const prefixes = (Array.isArray(def.prefix) ? def.prefix : [def.prefix]) as LinkPrefix[]
  return async (raw) => {
    try {
      const parsed = def.schema.safeParse(raw)
      if (!parsed.success) return { success: false, error: 'Check the form and try again.' }
      const input = parsed.data
      if (def.humanCheck) {
        const r = raw as { website?: unknown; fillMs?: unknown }
        if (typeof r.website === 'string' && r.website.trim())
          return { success: true, data: undefined as T }
        if (typeof r.fillMs !== 'number' || r.fillMs < MIN_FILL_MS)
          return { success: false, error: 'Please try again.' }
      }
      let link: Resolved = { state: 'invalid' }
      for (const p of prefixes) {
        link = await resolveToken(input.token, p)
        if (link.state !== 'invalid') break
      }
      if (link.state === 'invalid')
        return { success: false, error: STATE_SENTENCE.invalid!, state: 'invalid' }
      if (!allowed.includes(link.state))
        return {
          success: false,
          error: STATE_SENTENCE[link.state] ?? 'This link cannot do that.',
          state: link.state,
        }
      const h = await headers()
      const ip = ipHash(clientIp(h))
      const limits = await getSetting('links.rate_limits')
      const ok =
        def.limit === 'none'
          ? true
          : def.limit === 'fresh'
            ? await hit(`client-fresh:${link.link.id}`, {
                windowSeconds: 86_400,
                max: limits.freshLinkPerLinkPerDay,
              })
            : def.limit === 'upload'
              ? await hit(`client-upload:${link.link.id}`, {
                  windowSeconds: 3_600,
                  max: limits.uploadUrlPerLinkPerHour,
                })
              : (
                  await Promise.all([
                    hit(`client-submit:${link.link.id}`, {
                      windowSeconds: 3_600,
                      max: limits.submitPerLinkPerHour,
                    }),
                    hit(`client-submit-ip:${ip}`, {
                      windowSeconds: 3_600,
                      max: limits.submitPerIpPerHour,
                    }),
                  ])
                ).every(Boolean)
      if (!ok)
        return { success: false, error: 'Too many attempts. Try again in an hour, or email Indus.' }
      const data = await def.handler(input, { link, ipHash: ip, userAgent: h.get('user-agent') })
      return { success: true, data }
    } catch (error) {
      if (error instanceof SafeError) return { success: false, error: error.message }
      // Server-side only, with the request's context for Sentry; the browser gets a sentence.
      Sentry.withScope((scope) => {
        scope.setTag('client_action', def.name)
        Sentry.captureException(error)
      })
      if (process.env.NODE_ENV === 'development')
        console.error(`[client-action] ${def.name}`, error)
      return {
        success: false,
        error: 'Something went wrong. Try again in a minute, or email Indus.',
      }
    }
  }
}
