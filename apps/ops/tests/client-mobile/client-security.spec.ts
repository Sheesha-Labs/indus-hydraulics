import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'
import type { ClientLinkWorldOut, LinkStatePaths } from '../support/client-link-world'
import { scanClientPage } from '../support/client-scan'
import { runStep } from '../support/steps'

/** S18-T05 · the security scan of every client page and state at 390 × 844 (§6.9), as the desktop one. */
test.describe.configure({ mode: 'serial' })
test.setTimeout(300_000)

const PHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const tag = `s18x${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'e2e-s18')
let w: ClientLinkWorldOut
let st: LinkStatePaths

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(
    file,
    JSON.stringify({ tag, ref: `ENQ-2102-${String(Date.now()).slice(-6)}`, documents: true })
  )
  w = runStep('client-link-world', file) as unknown as ClientLinkWorldOut
  const sfile = join(dir, `${tag}-states.json`)
  writeFileSync(sfile, JSON.stringify({ documentId: w.documentId, ownerId: w.ownerId, tag }))
  st = runStep('client-link-states', sfile) as unknown as LinkStatePaths
})

test.afterAll(async () => {
  runStep('quotation-sequence', 'off')
  await db.mailbox.updateMany({
    where: { address: `sales-${tag}@example.test`, role: 'client' },
    data: { role: 'personal' },
  })
})

test('@client-security every client page and state at 390 × 844', async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent: PHONE_UA,
  })
  const page = await ctx.newPage()
  const paths = [
    w.path,
    `${w.path}/accept`,
    `${w.path}/changes`,
    ...Object.values(w.order!.docs).map((d) => d.path),
    w.order!.status.path,
    ...(['expired', 'regenerated', 'withdrawn', 'replaced', 'generating'] as const).map(
      (s) => st[s].path
    ),
    '/q/not.a-valid-token-at-all',
  ]
  const results = []
  for (const p of paths) {
    const r = await scanClientPage(page, p, w.forbidden)
    results.push({ ...r, width: await page.evaluate(() => document.documentElement.scrollWidth) })
  }
  writeFileSync(join(dir, `${tag}-security-phone.json`), JSON.stringify(results, null, 2))
  for (const r of results) {
    expect({
      path: r.path,
      leaks: r.leaks,
      outside: r.outside,
      iframes: r.iframes,
      axe: r.axe,
      wide: r.width > 390,
    }).toEqual({
      path: r.path,
      leaks: [],
      outside: [],
      iframes: 0,
      axe: [],
      wide: false,
    })
    expect(r.headers.referrer).toBe('no-referrer')
  }
  console.log(`client-security phone: ${results.length} pages scanned`)
  await ctx.close()
})
