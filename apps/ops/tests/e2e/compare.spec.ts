import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import { releaseSeedMailboxes } from '../../src/server/sourcing/testing/chasing-seed'
import { expect, test } from '../signed-in'
import type { CompareWorldOut as CompareWorld } from '../support/compare-world'
import { runStep } from '../support/steps'

/**
 * S16 · Compare (board 148) on the compare world (tests/support/compare-world.ts): four suppliers in three
 * currencies, landed in AED. Scenario cards pick a starting source; a cell is picked with a reason and stays an
 * override across reloads; Accept turns the Assistant's pick into the person's; the views switch the figure.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(150_000)

const tag = `s16e${Date.now().toString(36)}`
let w: CompareWorld

test.beforeAll(async () => {
  const dir = join(process.cwd(), 'test-results', 'e2e-s16')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}.json`)
  writeFileSync(
    file,
    JSON.stringify({
      tag,
      ref: `ENQ-2094-${String(Date.now()).slice(-6)}`,
      noSource: true,
      lesson: true,
    })
  )
  w = runStep('compare-world', file) as unknown as CompareWorld
})

test.afterAll(async () => {
  await releaseSeedMailboxes(db)
})

test('@b148 compare: scenario, override with a reason, accept, views', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.ref}/compare`)
  const main = page.locator('#content')
  const grid = main.getByRole('table', { name: 'Compare quotes by line' })
  await expect(grid).toBeVisible({ timeout: 90_000 })
  await expect(main.locator('[data-part="scenarios"] button')).toHaveCount(4)
  await expect(main.getByText('Nothing picked yet · Recommend sources: Suggest')).toBeVisible()

  // A scenario picks every quoted line.
  await main.getByRole('button', { name: /^Lowest landed/ }).click()
  await expect(main.getByRole('button', { name: /^Lowest landed/ })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await expect(main.getByText(/^Picked: Lowest landed · Recommend sources: Suggest$/)).toBeVisible()

  // Override line 3 with the cheaper, late supplier (the Assistant picks the one that meets the date).
  const row3 = grid.locator('[data-line="3"]')
  const cell = row3.getByRole('button', { name: /pick .* for line 3$/ }).nth(0)
  await cell.click()
  const pop = page.getByRole('dialog', { name: 'Pick this source' })
  await pop.getByRole('button', { name: 'Client prefers this make' }).click()
  await pop.getByRole('button', { name: 'Pick this source' }).click()
  await expect(pop).toBeHidden()
  await page.reload()
  await expect(row3.locator('[data-cell="override"]')).toContainText('Your pick')
  await expect(main.getByText(/^Picked: Lowest landed \+ 1 override \(#3\)/)).toBeVisible()
  const ev = await db.activityEvent.findFirst({
    where: { subjectId: w.lineIds[2]!, note: { contains: 'override' } },
    orderBy: { at: 'desc' },
  })
  expect(ev?.note).toMatch(/override · Client prefers this make$/)

  // The views change the figure and live in the URL.
  await main.getByRole('link', { name: 'As quoted' }).click()
  await expect(page).toHaveURL(/\?view=quoted$/)
  await expect(grid.locator('[data-line="1"]')).toContainText('EUR 10.40')

  const axe = await new AxeBuilder({ page }).include('#content').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])
})

test('@b148 accept: the Assistant’s pick becomes the person’s', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  // A fresh line state: clear line 1's picks so the suggestion shows Accept.
  await db.lineSelection.deleteMany({ where: { enquiryLineId: w.lineIds[0]! } })
  await db.enquiryLine.update({ where: { id: w.lineIds[0]! }, data: { selectedQuoteLineId: null } })
  await page.goto(`/enquiries/${w.ref}/compare`)
  const main = page.locator('#content')
  await main.getByRole('button', { name: "Accept the Assistant's pick for line 1" }).click()
  await expect(
    main.getByRole('button', { name: "Accept the Assistant's pick for line 1" })
  ).toBeHidden()
  const cur = await db.lineSelection.findFirstOrThrow({
    where: { enquiryLineId: w.lineIds[0]!, isCurrent: true },
  })
  expect([cur.selectedBy, cur.scenario]).toEqual(['user', 'assistant_pick'])
})

test('@b149 landed drawer: every row has a basis; override with a reason; clear restores', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.ref}/compare?landed=${w.cell['0:0']}`)
  const drawer = page.getByRole('complementary', { name: /^Landed AED/ })
  await expect(drawer).toBeVisible({ timeout: 90_000 })
  const table = drawer.getByRole('table', { name: 'Landed cost per unit' })
  await expect(table.getByRole('row', { name: /^Supplier price/ })).toContainText('EUR 10.40')
  await expect(table.getByRole('row', { name: /^Freight/ })).toContainText('Default %')
  await expect(drawer.getByRole('region', { name: 'Fallback when no data' })).toContainText(
    'Freight 4%, insurance 0.5%, duty 5%, bank 1%'
  )
  const title = drawer.getByRole('heading', { name: /^Landed AED/ })
  const before = (await title.textContent()) ?? ''

  await drawer.getByRole('button', { name: /^Override Freight/ }).click()
  await drawer.getByLabel('AED per unit').fill('9.50')
  await drawer.getByLabel('Why').fill('forwarder quote by phone')
  await drawer.getByRole('button', { name: 'Save' }).click()
  await expect(table.getByRole('row', { name: /^Freight/ })).toContainText('Override ·')
  await expect(table.getByRole('row', { name: /^Freight/ })).toContainText(
    'forwarder quote by phone'
  )
  await expect(drawer.getByRole('heading', { name: /^Landed AED/ })).not.toHaveText(before)

  await drawer.getByRole('button', { name: /^Clear the Freight/ }).click()
  await expect(table.getByRole('row', { name: /^Freight/ })).toContainText('Default %')
  await expect(drawer.getByRole('heading', { name: /^Landed AED/ })).toHaveText(before)

  const axe = await new AxeBuilder({ page }).include('#content').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])
  await drawer.getByRole('button', { name: 'Close' }).click()
  await expect(page).toHaveURL(new RegExp(`/enquiries/${w.ref}/compare$`))
})

test('@b151 coverage: counts per line, beside the grid', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.ref}/compare?view=coverage`)
  const cov = page.getByRole('region', { name: 'Coverage' })
  await expect(cov).toBeVisible({ timeout: 90_000 })
  await expect(cov).toContainText('Coverage · 11 lines')
  await expect(cov).toContainText('2+ quotes 4 · 1 quote 0 · none 7')
  await expect(page.getByRole('table', { name: 'Compare quotes by line' })).toBeVisible()
  const axe = await new AxeBuilder({ page }).include('#content').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])
})

test('@b150 deviations: accept prints on the quotation; ask client waits on the client', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  // Pick the alternative make on line 4 (index 3) so its deviation is on the line.
  await page.goto(`/enquiries/${w.ref}/compare`)
  const grid = page.getByRole('table', { name: 'Compare quotes by line' })
  await expect(grid).toBeVisible({ timeout: 90_000 })
  const no = (await db.enquiryLine.findUniqueOrThrow({ where: { id: w.lineIds[3]! } })).no
  await grid
    .locator(`[data-line="${no}"]`)
    .getByRole('button', { name: /Example Make|USD|pick .* for line/ })
    .last()
    .click()
  const pop = page.getByRole('dialog', { name: 'Pick this source' })
  await pop.getByLabel('Reason').fill('asked make not available')
  await pop.getByRole('button', { name: 'Pick this source' }).click()
  await expect(pop).toBeHidden()

  await page.goto(`/enquiries/${w.ref}/deviations`)
  const table = page.getByRole('table', { name: 'Deviations' })
  await expect(table).toBeVisible({ timeout: 90_000 })
  const row = table.getByRole('row', { name: new RegExp(`^#${no} Make`) })
  await expect(row).toContainText('Example Make AX-520')
  await row.getByRole('button', { name: /change the decision/ }).click()
  await page.getByRole('menuitem', { name: 'Accepted' }).click()
  await expect(row).toContainText(/Accepted by /)
  await expect(page.getByRole('region', { name: 'Prints as' })).toContainText(
    `Line ${no}: make Example Make AX-520`
  )

  await row.getByRole('button', { name: /change the decision/ }).click()
  await page.getByRole('menuitem', { name: 'Ask client' }).click()
  await expect(row).toContainText('Ask client')
  await expect(page.getByRole('region', { name: /^Ask client · 1/ })).toBeVisible()
  const axe = await new AxeBuilder({ page }).include('#content').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])
})

test('@b152 lessons: the chip in the cell and the card on Compare', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.ref}/compare`)
  const grid = page.getByRole('table', { name: 'Compare quotes by line' })
  await expect(grid).toBeVisible({ timeout: 90_000 })
  await expect(grid.locator('[data-line="1"]')).toContainText('Lesson')
  await expect(page.getByRole('region', { name: 'Lessons' })).toContainText(
    'Trims came three weeks late last time'
  )
})

test('@b153 states: one banner, the most severe first, the rest behind +n more', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.ref}/compare`)
  const states = page.locator('[data-part="compare-states"]')
  await expect(states).toBeVisible({ timeout: 90_000 })
  await expect(states.getByRole('alert').or(states.getByRole('status')).first()).toBeVisible()
  const more = states.getByRole('button', { name: /^\+\d+ more$/ })
  if (await more.count()) {
    await more.click()
    await expect(states).toContainText('Freight is a 4% default on')
  } else await expect(states).toContainText(/Freight is a 4% default on|regretted/)
})

test('@b169 no source: the way out, Quote as Not quoted with a reason', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.ref}/lines`)
  const table = page.getByRole('table', { name: 'Lines' })
  await expect(table).toBeVisible({ timeout: 90_000 })
  const row = table.locator(`[data-line="${w.noSourceNo}"]`)
  await expect(row).toContainText('No source found')
  await expect(
    page.getByRole('region', { name: `Line ${w.noSourceNo} · no source found` })
  ).toContainText('2 asked · 0 quoted')
  await page.getByRole('radio', { name: /Quote as Not quoted/ }).check()
  await page.getByLabel('Reason the quotation prints').fill('no source available')
  await page.getByRole('button', { name: 'Go ahead' }).click()
  await expect(row).toContainText('Not quoted')
  const axe = await new AxeBuilder({ page }).include('#content').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])
})

test('@s16-negotiate the cell popover opens Ask for better price beside the grid', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.ref}/compare`)
  const grid = page.getByRole('table', { name: 'Compare quotes by line' })
  await expect(grid).toBeVisible({ timeout: 90_000 })
  await grid
    .locator('[data-line="1"]')
    .getByRole('button', { name: /pick .* for line 1$/ })
    .first()
    .click()
  await page
    .getByRole('dialog', { name: 'Pick this source' })
    .getByRole('link', { name: 'Ask for better price' })
    .click()
  await expect(page).toHaveURL(/[?&]ask=/)
  const panel = page.getByRole('region', { name: /^Ask .* for a better price$/ })
  await expect(panel).toBeVisible()
  // The compare world's quotes were entered without a supplier email, so there is no thread to ask in.
  await expect(panel).toContainText('there is no supplier thread to ask in')
  await expect(panel.getByRole('button', { name: 'Draft the ask' })).toBeDisabled()
})
