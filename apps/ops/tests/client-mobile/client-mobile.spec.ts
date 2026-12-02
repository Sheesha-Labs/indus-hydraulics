import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'
import type { ClientLinkWorldOut } from '../support/client-link-world'
import { domScan } from '../support/client-scan'
import { runStep } from '../support/steps'

/**
 * S18 · the client pages at 390 × 844 (project client-mobile, §6.9): one column, the actions in a bar stuck to the
 * bottom of the screen with 44 px buttons, the lines as stacked rows with no sideways scroll, and the same DOM scan
 * as the desktop: no supplier name, supplier reference or unit cost anywhere in the page.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const PHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const tag = `s18m${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'e2e-s18')
let w: ClientLinkWorldOut

async function phone(browser: import('@playwright/test').Browser) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent: PHONE_UA,
  })
  return { ctx, page: await ctx.newPage() }
}

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(
    file,
    JSON.stringify({ tag, ref: `ENQ-2099-${String(Date.now()).slice(-6)}`, documents: true })
  )
  w = runStep('client-link-world', file) as unknown as ClientLinkWorldOut
})

test.afterAll(async () => {
  runStep('quotation-sequence', 'off')
  await db.mailbox.updateMany({
    where: { address: `sales-${tag}@example.test`, role: 'client' },
    data: { role: 'personal' },
  })
})

test('@b228-phone one column, sticky 44 px actions, stacked lines, no sideways scroll', async ({
  browser,
}) => {
  const { ctx, page } = await phone(browser)
  const res = await page.goto(w.path)
  expect(res?.status()).toBe(200)
  const main = page.locator('#content')
  await expect(main.getByRole('heading', { level: 1, name: `Quotation ${w.number}` })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await expect(main.locator('ol[aria-label="Quotation lines"]')).toBeVisible()
  await expect(main.locator('table[aria-label="Quotation lines"]')).toBeHidden()
  const bar = main.locator('[data-slot="actions"]')
  await expect(bar).toHaveCSS('position', 'sticky')
  for (const name of ['Accept this quotation', 'Ask for changes', 'Download PDF']) {
    const b = await bar.getByRole('link', { name }).boundingBox()
    expect(b!.height).toBeGreaterThanOrEqual(44)
    // In view while the page is at its top: the bar is stuck to the bottom of the screen.
    expect(b!.y + b!.height).toBeLessThanOrEqual(844)
  }
  await page.mouse.wheel(0, 2_000)
  const after = await bar.getByRole('link', { name: 'Accept this quotation' }).boundingBox()
  expect(after!.y + after!.height).toBeLessThanOrEqual(844)
  expect(await domScan(page, w.forbidden)).toEqual([])
  const a11y = await new AxeBuilder({ page }).analyze()
  expect(a11y.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual(
    []
  )
  await ctx.close()
})

test('@b229-phone accept and ask for changes fit the phone with 44 px controls', async ({
  browser,
}) => {
  const { ctx, page } = await phone(browser)
  for (const [path, button] of [
    [`${w.path}/accept`, 'Continue'],
    [`${w.path}/changes`, 'Send to Indus'],
  ] as const) {
    const res = await page.goto(path)
    expect(res?.status()).toBe(200)
    const main = page.locator('#content')
    await expect(main.getByRole('button', { name: button })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    expect(
      (await main.getByRole('button', { name: button }).boundingBox())!.height
    ).toBeGreaterThanOrEqual(44)
    expect(await domScan(page, w.forbidden)).toEqual([])
    const a11y = await new AxeBuilder({ page }).analyze()
    expect(a11y.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual(
      []
    )
  }
  await ctx.close()
})

test('@b230-phone order documents and the order status page fit the phone', async ({ browser }) => {
  const { ctx, page } = await phone(browser)
  for (const path of [...Object.values(w.order!.docs).map((d) => d.path), w.order!.status.path]) {
    const res = await page.goto(path)
    expect(res?.status()).toBe(200)
    await expect(page.locator('#content h1')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    expect(await domScan(page, w.forbidden)).toEqual([])
    for (const b of await page.getByRole('link', { name: 'Download PDF' }).all())
      expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
  await ctx.close()
})
