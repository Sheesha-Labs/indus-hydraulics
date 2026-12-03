import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/** S31-T03 · board 209: results by reference, a chip edits one parameter, a search is saved and reopened. */
test.describe('search results', () => {
  const name = `Example search ${Date.now().toString().slice(-6)}`

  test.afterAll(async () => {
    await db.savedSearch.deleteMany({ where: { name } })
  })

  test('find, filter, save, reopen', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    const [enquiry] = await db.$queryRaw<Array<{ ref: string }>>`
      SELECT ref FROM ops.enquiry WHERE "mergedIntoId" IS NULL AND ref ~ '^ENQ-[0-9]{4}-[0-9]{4}$'
       ORDER BY "receivedAt" DESC LIMIT 1`
    await page.goto(`/search?q=${encodeURIComponent(enquiry!.ref)}`)
    const main = page.locator('main#content')
    await expect(main.locator('[data-built="search"]')).toBeVisible()
    await expect(main.getByRole('link', { name: enquiry!.ref }).first()).toBeVisible()
    await main
      .getByRole('navigation', { name: 'Type' })
      .getByRole('link', { name: 'Enquiries' })
      .click()
    await expect(page).toHaveURL(/type=enquiry/)
    await page.getByRole('button', { name: 'Save search' }).click()
    await page.getByRole('textbox', { name: 'Name this search' }).fill(name)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const saved = page.getByRole('link', { name })
    await expect(saved).toBeVisible()
    await page.goto('/search')
    await page.getByRole('link', { name }).click()
    await expect(page).toHaveURL(/type=enquiry/)
    await expect(page).toHaveURL(new RegExp(`q=${enquiry!.ref}`))
  })
})
