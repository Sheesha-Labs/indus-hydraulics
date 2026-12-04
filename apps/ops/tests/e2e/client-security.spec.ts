import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { opsDb as db } from '@indus/ops-db'
import { expect, stripDevPortal, test } from '../signed-in'
import type { ClientLinkWorldOut, LinkStatePaths } from '../support/client-link-world'
import { PERSON_UA, scanClientPage } from '../support/client-scan'
import { runStep } from '../support/steps'

/**
 * S18-T05 · link states and security (board 231) at 1440 × 940: every state is a page a client understands (expired
 * and regenerated read the same, replaced keeps the R1 readable without Accept, withdrawn, generating, invalid as a
 * 404), a fresh-link request reaches Today with who asked and sends nothing, and every client page and state passes
 * the security scan: headers, no supplier name, reference, cost or console cookie name in the DOM, nothing loaded
 * from outside the app, no iframe, axe clean. The keyboard-only accept flow is here too.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(300_000)

const tag = `s18s${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'e2e-s18')
let w: ClientLinkWorldOut
let st: LinkStatePaths

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(
    file,
    JSON.stringify({ tag, ref: `ENQ-2101-${String(Date.now()).slice(-6)}`, documents: true })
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

test('@b231 every link state is its own page', async ({ browser }) => {
  const ctx = await browser.newContext({ userAgent: PERSON_UA })
  const page = await ctx.newPage()
  const h1 = () => page.locator('#content h1')
  for (const s of ['expired', 'regenerated'] as const) {
    await page.goto(st[s].path)
    await expect(h1()).toHaveText('This link has expired')
    await expect(page.getByText(/Links expire; the document doesn't\./)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Request a fresh link' })).toBeVisible()
  }
  await page.goto(st.withdrawn.path)
  await expect(h1()).toHaveText('No longer available')
  await expect(
    page.getByText('This document is no longer available. Please contact Indus.')
  ).toBeVisible()
  await page.goto(st.generating.path)
  await expect(h1()).toHaveText('Preparing your PDF')
  await page.goto(st.replaced.path)
  await expect(
    page.getByText(`This document was replaced by ${st.replacedByNumber}.`)
  ).toBeVisible()
  await expect(page.getByRole('link', { name: `View ${st.replacedByNumber}` })).toHaveAttribute(
    'href',
    /\/q\//
  )
  await expect(page.getByRole('link', { name: 'Accept this quotation' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Ask for changes' })).toHaveCount(0)
  await page.goto(`${st.replaced.path}/accept`)
  await expect(h1()).toHaveText('This document was replaced')
  const bad = await page.goto(`/q/${w.path.split('/').pop()!.slice(0, -4)}AAAA`)
  expect(bad?.status()).toBe(404)
  await expect(h1()).toHaveText('This link is not valid')
  await ctx.close()
})

test('@b231 a fresh-link request reaches Today with who asked, and nothing is sent', async ({
  browser,
}) => {
  const outbound = await db.outboundEmail.count()
  const ctx = await browser.newContext({ userAgent: PERSON_UA })
  const page = await ctx.newPage()
  await page.goto(st.expired.path)
  await page.getByLabel('Your email (optional)').fill(`buyer-${tag}@example.test`)
  await page.getByRole('button', { name: 'Request a fresh link' }).click()
  await expect(page.getByText('Indus will send you a fresh link by email.')).toBeVisible({
    timeout: 30_000,
  })
  await ctx.close()
  const sub = await db.clientPortalSubmission.findFirstOrThrow({
    where: { shareLinkId: st.expired.linkId, kind: 'request_fresh_link' },
  })
  expect(sub.email).toBe(`buyer-${tag}@example.test`)
  expect(
    await db.shareLinkEvent.count({
      where: { linkId: st.expired.linkId, kind: 'fresh_link_requested' },
    })
  ).toBe(1)
  const n = await db.notification.findFirstOrThrow({ where: { dedupeKey: `fresh_link:${sub.id}` } })
  expect(n).toMatchObject({ event: 'fresh_link_requested' })
  expect(n.body).toContain(`buyer-${tag}@example.test`)
  expect(await db.outboundEmail.count()).toBe(outbound)
})

test('@client-security every client page and state at 1440 × 940', async ({ browser }) => {
  const ctx = await browser.newContext({ userAgent: PERSON_UA })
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
  for (const p of paths) results.push(await scanClientPage(page, p, w.forbidden))
  writeFileSync(join(dir, `${tag}-security-desktop.json`), JSON.stringify(results, null, 2))
  for (const r of results) {
    expect({
      path: r.path,
      leaks: r.leaks,
      outside: r.outside,
      iframes: r.iframes,
      axe: r.axe,
    }).toEqual({
      path: r.path,
      leaks: [],
      outside: [],
      iframes: 0,
      axe: [],
    })
    expect(r.headers.robots).toContain('noindex')
    expect(r.headers.referrer).toBe('no-referrer')
    expect(r.headers.frame).toBe(true)
    expect(r.headers.cache).not.toMatch(/public|s-maxage/)
  }
  console.log(`client-security desktop: ${results.length} pages scanned`)
  await ctx.close()
})

test('@b231 keyboard-only: the accept flow moves on with the keyboard alone', async ({
  browser,
}) => {
  const ctx = await browser.newContext({ userAgent: PERSON_UA })
  await stripDevPortal(ctx)
  const page = await ctx.newPage()
  await page.goto(`${w.path}/accept`)
  const name = page.getByLabel('Your name')
  for (let i = 0; i < 25 && !(await name.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press('Tab')
  await expect(name).toBeFocused()
  await page.keyboard.type('Jordan Example')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Procurement lead')
  await page.keyboard.press('Tab')
  await page.keyboard.type(`kb-${tag}@example.test`)
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Purchase order number')).toBeVisible({ timeout: 30_000 })
  await ctx.close()
})
