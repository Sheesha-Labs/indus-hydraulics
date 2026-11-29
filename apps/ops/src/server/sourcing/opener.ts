import 'server-only'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { structuredCall } from '@indus/ops-ai'
import { opsDb } from '@indus/ops-db'
import { aiLedger } from '../assistant/ai-ledger'
import { assistantTransport, isAssistantConfigured } from '../assistant/model'
import {
  PROMPT_VERSION,
  rfqOpenerSchema,
  rfqOpenerUser,
  SYSTEM_PARTS,
} from '../assistant/prompts/rfq-opener.v1'

/**
 * The opener sentence of an RFQ (S12-T04, board 135 "Why this sentence"). With a website on the supplier's record,
 * Ops fetches ONE page of that site (https, the supplier's own domain only, no private addresses, 8 s, 1 MB) and
 * asks Sonnet for a sentence backed by a verbatim quote from it. No website, a failed fetch, or no supporting quote
 * → the generic opener from the template, marked generic ("Without a page to cite, the opener stays generic").
 * An opener for the same supplier and trade younger than 90 days is reused.
 */
export interface Opener {
  sentence: string
  sourceUrl: string | null
  quote: string | null
  generic: boolean
  reused: boolean
}

const MAX_BYTES = 1_000_000
const MAX_TEXT = 12_000
const REUSE_DAYS = 90

/** Private, loopback, link-local and other non-public addresses: never fetched. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number) as [number, number]
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    )
  }
  const v6 = ip.toLowerCase()
  return (
    v6 === '::1' ||
    v6 === '::' ||
    v6.startsWith('fc') ||
    v6.startsWith('fd') ||
    v6.startsWith('fe80') ||
    v6.startsWith('::ffff:')
  )
}

const registrable = (host: string) => host.toLowerCase().replace(/^www\./, '')

/** The supplier's own host from its website or first domain. */
export function supplierHost(website: string | null, domains: readonly string[]): string | null {
  const raw = website?.trim() || domains[0]?.trim()
  if (!raw) return null
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    return u.hostname.toLowerCase()
  } catch {
    return null
  }
}

export function pageText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT)
}

/** Fetch one page of the supplier's own site, or null. Redirects only within the same registrable domain. */
export async function fetchSupplierPage(
  host: string,
  deps: { fetch?: typeof fetch; resolve?: (h: string) => Promise<string[]> } = {}
): Promise<{ url: string; text: string } | null> {
  const resolve =
    deps.resolve ?? (async (h: string) => (await lookup(h, { all: true })).map((a) => a.address))
  const doFetch = deps.fetch ?? fetch
  let url = `https://${host}/`
  for (let hop = 0; hop < 3; hop++) {
    const u = new URL(url)
    if (u.protocol !== 'https:' || registrable(u.hostname) !== registrable(host)) return null
    const addrs = await resolve(u.hostname).catch(() => [])
    if (!addrs.length || addrs.some(isPrivateAddress)) return null
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 8_000)
    try {
      const res = await doFetch(url, {
        redirect: 'manual',
        signal: ctrl.signal,
        headers: { 'user-agent': 'IndusOperations/1.0 (supplier page check)', accept: 'text/html' },
      })
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get('location')
        if (!next) return null
        url = new URL(next, url).toString()
        continue
      }
      if (!res.ok || !(res.headers.get('content-type') ?? '').includes('text/html')) return null
      const buf = new Uint8Array(await res.arrayBuffer())
      if (buf.length > MAX_BYTES) return null
      const text = pageText(new TextDecoder().decode(buf))
      return text.length > 40 ? { url, text } : null
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }
  return null
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()

export async function draftOpener(
  input: {
    supplierId: string
    tradeId: string | null
    tradeName: string
    parts: readonly string[]
    genericOpener: string
    enquiryId: string | null
  },
  deps: { fetchPage?: typeof fetchSupplierPage; now?: Date } = {}
): Promise<Opener> {
  const now = deps.now ?? new Date()
  const generic: Opener = {
    sentence: input.genericOpener,
    sourceUrl: null,
    quote: null,
    generic: true,
    reused: false,
  }
  // Reuse a recent cited opener for the same supplier and trade.
  const recent = await opsDb.supplierRfqRecipient.findFirst({
    where: {
      supplierId: input.supplierId,
      openerGeneric: false,
      openerSentence: { not: null },
      openerFetchedAt: { gte: new Date(now.getTime() - REUSE_DAYS * 86_400_000) },
      rfq: { tradeGroup: { tradeId: input.tradeId } },
    },
    orderBy: { openerFetchedAt: 'desc' },
    select: { openerSentence: true, openerSourceUrl: true },
  })
  if (recent?.openerSentence)
    return {
      sentence: recent.openerSentence,
      sourceUrl: recent.openerSourceUrl,
      quote: null,
      generic: false,
      reused: true,
    }

  const s = await opsDb.company.findUnique({
    where: { id: input.supplierId },
    select: { website: true, domains: true },
  })
  const host = s ? supplierHost(s.website, s.domains) : null
  if (!host || !isAssistantConfigured()) return generic
  const page = await (deps.fetchPage ?? fetchSupplierPage)(host)
  if (!page) return generic
  const res = await structuredCall({
    route: 'draft',
    purpose: 'draft',
    system: SYSTEM_PARTS,
    user: rfqOpenerUser({
      trade: input.tradeName,
      parts: input.parts,
      url: page.url,
      page: page.text,
    }),
    zod: rfqOpenerSchema,
    maxTokens: 600,
    promptVersion: PROMPT_VERSION,
    enquiryId: input.enquiryId,
    actionId: null,
    ledger: aiLedger,
    transport: assistantTransport(),
  }).catch(() => null)
  if (!res?.ok) return generic
  const { sentence, quote } = res.value
  if (!sentence.trim() || !quote.trim() || !squash(page.text).includes(squash(quote)))
    return generic
  return {
    sentence: sentence.trim(),
    sourceUrl: page.url,
    quote: quote.trim(),
    generic: false,
    reused: false,
  }
}
