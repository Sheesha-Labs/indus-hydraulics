import { expect, test } from '../signed-in'
import { ENQ } from './route-table'

/** S29 · boards 162-163: the index finds a part by any spelling and opens its page (T7, one primary, no margin leak). */
test.describe('parts', () => {
  test('the index opens a part page', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto('/parts')
    const main = page.locator('main#content')
    await expect(main.locator('[data-built="parts"]')).toBeVisible()
    const first = main.locator('[role="row"] a[href^="/parts/"]').first()
    await expect(first).toBeVisible()
    const partNo = (await first.innerText()).trim()
    await page.goto(
      `/parts?q=${encodeURIComponent(partNo.toLowerCase().replace(/[^a-z0-9]/g, ' '))}`
    )
    await expect(main.locator('[role="row"] a[href^="/parts/"]').first()).toHaveText(partNo)
    await main.locator('[role="row"] a[href^="/parts/"]').first().click()
    await expect(main.locator('[data-template="T7"]')).toBeVisible()
    await expect(main.locator('[data-built="part"]')).toBeVisible()
    await expect(main.locator('h1')).toHaveCount(1)
    await expect(main.getByRole('button', { name: 'Add note' })).toBeVisible()
  })

  test('a Helper without margins sees no margin', async ({ page, signedInAs }) => {
    await signedInAs('helper')
    await page.goto('/parts')
    const first = page.locator('main#content [role="row"] a[href^="/parts/"]').first()
    await first.click()
    await expect(page.locator('[data-built="part"]')).toBeVisible()
    await expect(page.getByText('Typical margin')).toHaveCount(0)
  })

  test('the catalogue match opens for an enquiry, with no stock claims', async ({
    page,
    signedInAs,
  }) => {
    await signedInAs('owner')
    const res = await page.goto(`/parts/catalogue-match/${ENQ.split('/').pop()}`)
    expect(res?.status()).toBe(200)
    const main = page.locator('main#content')
    await expect(main.locator('[data-built="catalogue-match"]')).toBeVisible()
    await expect(main.locator('[data-template="T6"]')).toBeVisible()
    await expect(main.getByRole('button', { name: 'Save matches' })).toBeVisible()
    await expect(main.getByText(/stock/i)).toHaveCount(0)
  })
})
