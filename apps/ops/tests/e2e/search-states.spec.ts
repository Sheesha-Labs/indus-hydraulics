import { expect, test } from '../signed-in'

/** S31-T05 · board 211: a known reference that is not in Operations, and a search with no results. */
test.describe('search states', () => {
  test('not imported and no results', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto('/search?q=ENQ-2019-9871')
    const main = page.locator('main#content')
    await expect(main.locator('[data-variant="not_imported"]')).toContainText(
      'ENQ-2019-9871 is not in Operations yet'
    )
    await expect(main.getByRole('link', { name: 'Search mail' })).toBeVisible()
    await page.goto('/search?q=qqzzxxvvqq')
    await expect(main.locator('[data-variant="no_results"]')).toContainText(
      'No results for ‘qqzzxxvvqq’.'
    )
  })
})
