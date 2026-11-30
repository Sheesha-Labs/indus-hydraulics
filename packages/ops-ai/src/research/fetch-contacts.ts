import {
  CONTACT_PATHS,
  extractContacts,
  extractPhones,
  registrableDomain,
  type FoundContact,
} from '@indus/ops-core'
import { ALLOW_ALL, parseRobots, type RobotsPolicy } from './robots'
import { SourceTexts } from './sources'

/**
 * Contacts verified on the supplier's own pages (S13-T01, boards 124 and 126). Ops fetches at most `pageCap` pages
 * of the candidate's registrable domain itself — never through the model — honours robots.txt, and returns an
 * email or phone as `on_page` only when it appears verbatim in that HTML. Nothing is ever constructed ("info@" +
 * domain is never guessed). Contacts the model named, or found off the supplier's domain, come back
 * `directory_only`: shown, never used for sending.
 *
 * The page fetcher is injected: the app's SSRF-guarded fetch (https, public addresses, size and time limits).
 */
export interface FetchedPage {
  url: string
  status: number
  contentType: string
  body: string
}

export type PageFetcher = (url: string, opts: { userAgent: string }) => Promise<FetchedPage | null>

export type PageOutcome = 'ok' | 'robots' | 'off_domain' | 'failed'

export interface ContactFetchResult {
  contacts: FoundContact[]
  pages: { url: string; outcome: PageOutcome }[]
  /** Text of every page fetched, for checking evidence quotes. */
  sources: SourceTexts
  robotsBlocked: boolean
}

export interface ContactFetchInput {
  website: string
  /** Pages the model pointed at (contact, export page); off-domain ones are refused. */
  pages: readonly string[]
  /** Evidence URLs on the same domain, fetched so their quotes can be checked. */
  evidenceUrls?: readonly string[]
  named?: readonly { kind: 'email' | 'phone' | 'person'; value: string; url: string }[]
  userAgent: string
  pageCap: number
  fetchPage: PageFetcher
  now?: () => Date
}

function pageLabel(url: string): string {
  const path = new URL(url).pathname.toLowerCase()
  if (path === '/' || path === '') return 'Home page'
  if (/contact|impressum|kontakt/.test(path)) return 'Contact page'
  if (/export/.test(path)) return 'Export page'
  if (/about/.test(path)) return 'About page'
  if (/product|catalog/.test(path)) return 'Product page'
  return 'Page'
}

function htmlText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

const digits = (s: string) => s.replace(/\D/g, '').replace(/^00/, '')

export async function fetchContacts(i: ContactFetchInput): Promise<ContactFetchResult> {
  const now = i.now ?? (() => new Date())
  const sources = new SourceTexts()
  const pages: ContactFetchResult['pages'] = []
  const contacts: FoundContact[] = []
  const own = registrableDomain(i.website)
  if (!own) return { contacts: namedOnly(i.named ?? []), pages, sources, robotsBlocked: false }

  let root: URL
  try {
    root = new URL(/^https?:\/\//i.test(i.website) ? i.website : `https://${i.website}`)
  } catch {
    return { contacts: namedOnly(i.named ?? []), pages, sources, robotsBlocked: false }
  }
  const origin = `https://${root.hostname}`

  let robots: RobotsPolicy = ALLOW_ALL
  let robotsBlocked = false
  const r = await i.fetchPage(`${origin}/robots.txt`, { userAgent: i.userAgent }).catch(() => null)
  if (r && r.status >= 500) robots = () => false
  else if (r && r.status < 400) robots = parseRobots(r.body, i.userAgent)

  const wanted = [
    `${origin}/`,
    ...i.pages,
    ...(i.evidenceUrls ?? []),
    ...CONTACT_PATHS.slice(0, 3).map((p) => `${origin}${p}`),
  ]
  const queue: string[] = []
  for (const w of wanted) {
    try {
      const u = new URL(w, origin).toString()
      if (!queue.includes(u)) queue.push(u)
    } catch {
      /* not a URL: skipped */
    }
  }

  let fetched = 0
  for (const url of queue) {
    if (fetched >= i.pageCap) break
    const u = new URL(url)
    if (registrableDomain(u.hostname) !== own) {
      pages.push({ url, outcome: 'off_domain' })
      continue
    }
    if (!robots(`${u.pathname}${u.search}`)) {
      robotsBlocked = true
      pages.push({ url, outcome: 'robots' })
      continue
    }
    fetched += 1
    const page = await i.fetchPage(url, { userAgent: i.userAgent }).catch(() => null)
    if (!page || page.status >= 400 || !page.contentType.includes('html')) {
      pages.push({ url, outcome: 'failed' })
      continue
    }
    pages.push({ url, outcome: 'ok' })
    sources.add(url, htmlText(page.body))
    const fetchedAt = now().toISOString()
    const label = pageLabel(url)
    for (const e of extractContacts({ html: page.body, pageUrl: url, ownDomain: own })) {
      if (
        contacts.some((c) => c.kind === 'email' && c.value.toLowerCase() === e.email.toLowerCase())
      )
        continue
      contacts.push({
        kind: 'email',
        value: e.email,
        verification: e.onOwnDomain ? 'on_page' : 'directory_only',
        sourceUrl: url,
        fetchedAt,
        label,
      })
    }
    for (const p of extractPhones({ html: page.body, pageUrl: url })) {
      if (contacts.some((c) => c.kind === 'phone' && digits(c.value) === digits(p.phone))) continue
      contacts.push({
        kind: 'phone',
        value: p.phone,
        verification: 'on_page',
        sourceUrl: url,
        fetchedAt,
        label,
      })
    }
  }

  // What the model named but Ops did not find on the supplier's pages: shown as directory only.
  for (const n of i.named ?? []) {
    const known = contacts.some((c) =>
      c.kind === 'phone' && n.kind === 'phone'
        ? digits(c.value) === digits(n.value)
        : c.value.toLowerCase() === n.value.trim().toLowerCase()
    )
    if (!known) contacts.push(...namedOnly([n]))
  }
  return { contacts, pages, sources, robotsBlocked }
}

function namedOnly(
  named: readonly { kind: 'email' | 'phone' | 'person'; value: string; url: string }[]
): FoundContact[] {
  return named.map((n) => ({
    kind: n.kind,
    value: n.value.trim(),
    verification: 'directory_only' as const,
    sourceUrl: n.url || null,
    fetchedAt: null,
    label: 'Directory',
  }))
}

/**
 * Evidence pages on other sites (a directory, a maker's locator, a marketplace listing): Ops fetches each URL itself
 * (robots.txt honoured, at most `cap` pages) only to check the quote is really on it. Nothing from these pages ever
 * becomes a contact.
 */
export async function fetchEvidencePages(
  urls: readonly string[],
  opts: { userAgent: string; cap: number; fetchPage: PageFetcher }
): Promise<SourceTexts> {
  const sources = new SourceTexts()
  const robotsByOrigin = new Map<string, RobotsPolicy>()
  let n = 0
  for (const raw of [...new Set(urls)]) {
    if (n >= opts.cap) break
    let u: URL
    try {
      u = new URL(raw)
    } catch {
      continue
    }
    if (u.protocol !== 'https:') continue
    let robots = robotsByOrigin.get(u.origin)
    if (!robots) {
      const r = await opts
        .fetchPage(`${u.origin}/robots.txt`, { userAgent: opts.userAgent })
        .catch(() => null)
      robots =
        r && r.status >= 500
          ? () => false
          : r && r.status < 400
            ? parseRobots(r.body, opts.userAgent)
            : ALLOW_ALL
      robotsByOrigin.set(u.origin, robots)
    }
    if (!robots(`${u.pathname}${u.search}`)) continue
    n++
    const page = await opts.fetchPage(u.toString(), { userAgent: opts.userAgent }).catch(() => null)
    if (page && page.status < 400 && page.contentType.includes('html'))
      sources.add(u.toString(), htmlText(page.body))
  }
  return sources
}
