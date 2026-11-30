import 'server-only'
import { lookup } from 'node:dns/promises'
import { registrableDomain } from '@indus/ops-core'
import type { FetchedPage, PageFetcher } from '@indus/ops-ai'
import { isPrivateAddress } from './opener'

/**
 * Ops's own fetch of a supplier page for research (S13-T01/T02), with the opener's guards (S12-T04): https only,
 * public addresses only (every resolved address checked, each redirect re-checked), redirects only within the same
 * registrable domain, 8 s, 2 MB. Used for contact pages, evidence pages and robots.txt; never through the model.
 */
const MAX_BYTES = 2_000_000
const TIMEOUT_MS = 8_000

export function safePageFetcher(
  deps: { fetch?: typeof fetch; resolve?: (h: string) => Promise<string[]> } = {}
): PageFetcher {
  const resolve =
    deps.resolve ?? (async (h: string) => (await lookup(h, { all: true })).map((a) => a.address))
  const doFetch = deps.fetch ?? fetch
  return async (start, { userAgent }) => {
    let url = start
    const home = registrableDomain(new URL(start).hostname)
    for (let hop = 0; hop < 3; hop++) {
      const u = new URL(url)
      if (u.protocol !== 'https:' || registrableDomain(u.hostname) !== home) return null
      const addrs = await resolve(u.hostname).catch(() => [])
      if (!addrs.length || addrs.some(isPrivateAddress)) return null
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
      try {
        const res = await doFetch(url, {
          redirect: 'manual',
          signal: ctrl.signal,
          headers: { 'user-agent': userAgent, accept: 'text/html,text/plain;q=0.9' },
        })
        if (res.status >= 300 && res.status < 400) {
          const next = res.headers.get('location')
          if (!next) return null
          url = new URL(next, url).toString()
          continue
        }
        const buf = new Uint8Array(await res.arrayBuffer())
        if (buf.length > MAX_BYTES) return null
        return {
          url,
          status: res.status,
          contentType: res.headers.get('content-type') ?? '',
          body: new TextDecoder().decode(buf),
        } satisfies FetchedPage
      } catch {
        return null
      } finally {
        clearTimeout(timer)
      }
    }
    return null
  }
}
