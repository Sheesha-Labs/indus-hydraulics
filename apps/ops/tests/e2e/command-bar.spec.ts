import { opsDb as db } from '@indus/ops-db'
import type { Page } from '@playwright/test'
import { expect, test } from '../signed-in'

/** Today, hydrated (the hotkeys and the sidebar search are bound), then the bar opened from its trigger. */
async function openBar(page: Page) {
  await page.goto('/today')
  await expect(page.locator('main#content').getByRole('heading').first()).toBeVisible()
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-part="sidebar-toggle"]')
    return el !== null && Object.keys(el).some((k) => k.startsWith('__reactProps'))
  })
  await page
    .locator('[data-part="sidebar"]')
    .getByRole('button', { name: /^Search/ })
    .click()
  const bar = page.getByRole('dialog', { name: 'Command bar' })
  await expect(bar.getByRole('combobox')).toBeFocused()
  return bar
}

/**
 * S31-T02 · board 208, command bar: a reference is recognised before the network answers and opens its record;
 * the search read finds a record by a short form; a question offers the Assistant with its query line.
 */
test.describe('command bar search', () => {
  test('a reference opens its record; records come from the index', async ({
    page,
    signedInAs,
  }) => {
    await signedInAs('owner')
    const [enquiry] = await db.$queryRaw<Array<{ ref: string }>>`
      SELECT ref FROM ops.enquiry WHERE "mergedIntoId" IS NULL AND ref ~ '^ENQ-[0-9]{4}-[0-9]{4}$'
       ORDER BY "receivedAt" DESC LIMIT 1`
    if (!enquiry) throw new Error('no enquiry in the fixture')
    const bar = await openBar(page)
    const input = bar.getByRole('combobox', { name: 'Search or run a command' })
    await input.fill(enquiry.ref.toLowerCase())
    await expect(bar.getByRole('group', { name: 'Recognised reference' })).toBeVisible()
    await expect(bar.getByRole('group', { name: 'Records' })).toBeVisible({ timeout: 15_000 })
    await input.press('Enter')
    await expect(page).toHaveURL(new RegExp(`/enquiries/${enquiry.ref}`))
  })

  test('a question offers the Assistant and says its answers show their query', async ({
    page,
    signedInAs,
  }) => {
    await signedInAs('owner')
    const bar = await openBar(page)
    await bar.getByRole('combobox').fill('which orders are late?')
    await expect(bar.getByRole('option', { name: /Ask the Assistant/ })).toBeVisible()
    await expect(bar.getByText('Answers show their query')).toBeVisible()
  })
})
