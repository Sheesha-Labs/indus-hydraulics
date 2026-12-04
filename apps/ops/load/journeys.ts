/**
 * S37-T02 · the two read-only journeys the load test loops. Navigation is by URL and by links; every click goes
 * through `safeClick`, which reads the control's accessible name and refuses a mutating one (guard.ts). The live
 * counts poll on their own while a page is open, as in the real UI.
 */
import type { Page } from '@playwright/test'
import { assertReadOnlyName } from './guard'

const think = (page: Page) => page.waitForTimeout(3000 + Math.random() * 5000)

export async function safeClick(page: Page, role: 'link' | 'tab', name: RegExp | string) {
  const el = page.getByRole(role, { name }).first()
  if (!(await el.count())) return false
  const label = (await el.getAttribute('aria-label')) ?? (await el.innerText()).trim()
  assertReadOnlyName(label)
  await el.click()
  await page.waitForLoadState('domcontentloaded')
  return true
}

async function visit(page: Page, path: string) {
  await page.goto(path, { waitUntil: 'domcontentloaded' })
  await think(page)
}

/** Refs to open: the first rows of the index the journey is on (read from links, never typed in). */
async function refsOn(page: Page, prefix: string, n: number): Promise<string[]> {
  const hrefs = await page
    .locator(`a[href^="${prefix}"]`)
    .evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''))
  return [...new Set(hrefs.filter((h) => h.split('/').length === prefix.split('/').length))].slice(
    0,
    n
  )
}

export async function ownerJourney(page: Page) {
  await visit(page, '/today')
  await visit(page, '/review')
  for (let i = 0; i < 5; i++) if (!(await safeClick(page, 'link', /^Open/))) break
  for (const f of ['sales', 'purchase', 'unsure']) await visit(page, `/mail/${f}`)
  await visit(page, '/enquiries')
  for (const ref of await refsOn(page, '/enquiries/ENQ-', 3)) {
    await visit(page, ref)
    for (const tab of ['lines', 'suppliers', 'compare']) await visit(page, `${ref}/${tab}`)
  }
  await visit(page, '/quotations')
  await visit(page, '/orders')
  await visit(page, '/money')
  for (const q of ['ENQ-', 'IH-RFQ-', 'INDUS/Q', 'SO-', 'valve'])
    await visit(page, `/search?q=${encodeURIComponent(q)}`)
}

export async function helperJourney(page: Page) {
  await visit(page, '/today')
  await visit(page, '/mail/purchase')
  await visit(page, '/enquiries')
  const [ref] = await refsOn(page, '/enquiries/ENQ-', 1)
  if (ref) await visit(page, `${ref}/rfqs`)
  await visit(page, '/suppliers')
  await visit(page, '/parts')
  await visit(page, '/search?q=valve')
}
