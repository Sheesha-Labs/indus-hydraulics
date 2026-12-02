import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'
import type { ClientLinkWorldOut } from '../support/client-link-world'
import { runStep } from '../support/steps'

/**
 * S18 · client pages (boards 228–231) on the client-link world (tests/support/client-link-world.ts): an issued,
 * sent INDUS/Q quotation shared with one active link. No session is used for a client page: each test opens the
 * link in a fresh context with a person's browser (headless Chromium names itself, and is skipped as a bot).
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

export const PERSON_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const BOT_UA = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'

const tag = `s18e${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'e2e-s18')
let w: ClientLinkWorldOut

/** Body text and every attribute value: none may hold a supplier name, their quote ref or a unit cost. */
export async function domScan(page: Page, forbidden: readonly string[]): Promise<string[]> {
  const text = await page.evaluate(() => {
    const parts = [document.body.innerText]
    for (const el of Array.from(document.querySelectorAll('*')))
      for (const a of Array.from(el.attributes)) parts.push(a.value)
    return parts.join('\n')
  })
  return forbidden.filter((f) =>
    new RegExp(`(?<![\\d,.])${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d])`).test(text)
  )
}

async function opens(): Promise<number> {
  return db.shareLinkEvent.count({ where: { linkId: w.linkId, kind: 'opened' } })
}

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(file, JSON.stringify({ tag, ref: `ENQ-2098-${String(Date.now()).slice(-6)}` }))
  w = runStep('client-link-world', file) as unknown as ClientLinkWorldOut
})

test.afterAll(async () => {
  runStep('quotation-sequence', 'off')
  await db.mailbox.updateMany({
    where: { address: `sales-${tag}@example.test`, role: 'client' },
    data: { role: 'personal' },
  })
})

test('@b228 the online quotation: client columns only, headers, validity, no supplier data', async ({
  browser,
}) => {
  const ctx = await browser.newContext({ userAgent: PERSON_UA })
  const page = await ctx.newPage()
  const res = await page.goto(w.path)
  expect(res?.status()).toBe(200)
  const h = res!.headers()
  expect(h['x-robots-tag']).toContain('noindex, nofollow, noarchive')
  expect(h['referrer-policy']).toBe('no-referrer')
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'")
  // Next sets Cache-Control on a page itself: never cacheable (dev "no-cache", production "private, no-store").
  expect(h['cache-control']).toMatch(/no-store|no-cache/)
  expect(h['cache-control']).not.toMatch(/public|s-maxage/)

  const main = page.locator('#content')
  await expect(main.getByRole('heading', { level: 1, name: `Quotation ${w.number}` })).toBeVisible()
  await expect(main.getByText(/^Quotation · \d{1,2} [A-Z][a-z]{2} \d{4}$/)).toBeVisible()
  await expect(main.getByText('Prepared for')).toBeVisible()
  const headers = await main.locator('table[aria-label="Quotation lines"] th').allInnerTexts()
  for (const hd of headers) expect(hd).not.toMatch(/supplier|cost|margin|landed|state/i)
  await expect(main.getByText(/^Valid until \d{1,2} [A-Z][a-z]{2} \d{4}$/)).toBeVisible()
  await expect(main.getByText(/days? left|expires in/i)).toHaveCount(0)
  await expect(main.getByRole('link', { name: 'Accept this quotation' })).toBeVisible()
  await expect(main.getByRole('link', { name: 'Ask for changes' })).toBeVisible()
  await expect(main.getByRole('link', { name: 'Download PDF' })).toBeVisible()
  expect(await domScan(page, w.forbidden)).toEqual([])
  expect(await page.locator('iframe').count()).toBe(0)
  const outside = await page.evaluate(() =>
    Array.from(document.querySelectorAll('img[src], script[src]'))
      .map((e) => (e as HTMLImageElement).src)
      .filter((s) => !s.startsWith(location.origin) && !s.startsWith('data:'))
  )
  expect(outside).toEqual([])
  const a11y = await new AxeBuilder({ page }).analyze()
  expect(a11y.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual(
    []
  )

  // The open is recorded after the response: one event, the quotation viewed, a quiet notice.
  await expect.poll(opens, { timeout: 30_000 }).toBeGreaterThanOrEqual(1)
  const ev = await db.shareLinkEvent.findFirstOrThrow({
    where: { linkId: w.linkId, kind: 'opened' },
    orderBy: { at: 'asc' },
  })
  expect(ev.deviceLabel).toBe('Chrome on Windows')
  expect(ev.deviceHash).toMatch(/^[0-9a-f]{64}$/)
  const q = await db.quotation.findUniqueOrThrow({
    where: { id: w.quotationId! },
    select: { status: true },
  })
  expect(q.status).toBe('viewed')
  await ctx.close()
})

/** A request that stops reading at the headers: a prefetch response may stream its dynamic parts for long. */
async function probe(path: string, headers: Record<string, string>): Promise<number> {
  const base = test.info().project.use.baseURL ?? 'http://localhost:3100'
  const res = await fetch(new URL(path, base), { headers, redirect: 'manual' })
  await res.body?.cancel()
  return res.status
}

test('@b228 bots, link previews and prefetches never count as an open', async ({ browser }) => {
  const before = await opens()
  const bot = await browser.newContext({ userAgent: BOT_UA })
  await (await bot.newPage()).goto(w.path)
  await bot.close()
  expect(await probe(w.path, { 'next-router-prefetch': '1', 'user-agent': PERSON_UA })).toBe(200)
  expect(await probe(w.path, { purpose: 'prefetch', 'user-agent': PERSON_UA })).toBe(200)
  expect(await probe(w.path, { 'sec-purpose': 'prefetch', 'user-agent': PERSON_UA })).toBe(200)
  expect(await probe(w.path, { 'user-agent': 'WhatsApp/2.23.20.0' })).toBe(200)
  await new Promise((r) => setTimeout(r, 4_000))
  expect(await opens()).toBe(before)
})

test('@b228 Download PDF serves the issued file and records the download', async ({ request }) => {
  const token = w.path.split('/').pop()!
  const res = await request.get(`/api/client/pdf/${token}`, {
    maxRedirects: 0,
    headers: { 'user-agent': PERSON_UA },
  })
  // Local storage streams the bytes; production answers 302 to a 60-second signed URL.
  expect([200, 302]).toContain(res.status())
  expect(res.headers()['referrer-policy']).toBe('no-referrer')
  if (res.status() === 200) {
    const body = await res.body()
    expect(body.subarray(0, 5).toString()).toBe('%PDF-')
    const v = await db.documentVersion.findFirstOrThrow({
      where: { documentId: w.documentId },
      orderBy: { version: 'desc' },
      select: { sha256: true },
    })
    const { createHash } = await import('node:crypto')
    expect(createHash('sha256').update(body).digest('hex')).toBe(v.sha256)
  }
  await expect
    .poll(() => db.shareLinkEvent.count({ where: { linkId: w.linkId, kind: 'downloaded_pdf' } }), {
      timeout: 30_000,
    })
    .toBe(1)
  expect(
    (await request.get('/api/client/pdf/not.avalidtoken-at-all', { maxRedirects: 0 })).status()
  ).toBe(404)
})
