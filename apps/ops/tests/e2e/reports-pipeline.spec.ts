import { expect, test } from '../signed-in'

/**
 * S33-T04 · board 55, Pipeline & margin: the owner switch is a link; the Owner sees the margin trend and margin by
 * category; a Helper without margins sees the stage and forecast cards and "Margins are hidden for your role" where
 * margins would be, with no margin percentage in the page.
 */
test.describe('reports · pipeline', () => {
  test('owner view and the owner switch', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto('/reports/pipeline')
    const main = page.locator('main#content [data-built="reports-pipeline"]')
    await expect(main.locator('figure').filter({ hasText: 'By stage' })).toBeVisible()
    await expect(
      main.locator('figure').filter({ hasText: 'Forecast · expected PO month' })
    ).toBeVisible()
    await expect(
      main.locator('figure').filter({ hasText: 'Average margin on quotations sent' })
    ).toBeVisible()
    await expect(main.getByText('Margins are hidden for your role')).toHaveCount(0)
    const helperTab = page
      .getByRole('navigation', { name: 'Whose pipeline' })
      .getByRole('link')
      .nth(2)
    await helperTab.click()
    await expect(page).toHaveURL(/owner=helper/)
  })

  test('a Helper without margins sees no margin figures', async ({ page, signedInAs }) => {
    await signedInAs('helper')
    await page.goto('/reports/pipeline')
    const main = page.locator('main#content [data-built="reports-pipeline"]')
    await expect(main.locator('figure').filter({ hasText: 'By stage' })).toBeVisible()
    await expect(main.getByText('Margins are hidden for your role').first()).toBeVisible()
    await expect(
      main.locator('figure').filter({ hasText: 'Average margin on quotations sent' })
    ).toHaveCount(0)
    await expect(main.getByText('Margin by category · quoted')).toBeVisible()
  })
})
