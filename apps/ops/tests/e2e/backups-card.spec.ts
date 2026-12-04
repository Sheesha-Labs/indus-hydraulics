import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '../signed-in'

/**
 * S37-T04 · board 217 Backups card: the latest storage copy, dump and restore drill with their next dates, the same
 * read-out for the Helper; axe clean.
 */
for (const who of ['owner', 'helper'] as const) {
  test(`@s37 backups card on Data and privacy (${who})`, async ({ page, signedInAs }) => {
    await signedInAs(who)
    await page.goto('/settings/privacy')
    const card = page.locator('[data-built="backups"]')
    await expect(card).toBeVisible({ timeout: 30_000 })
    await expect(card).toContainText('Last storage backup')
    await expect(card).toContainText('Last database dump')
    await expect(card).toContainText('Last restore drill')
    await expect(card).toContainText('Next:')
    const axe = await new AxeBuilder({ page }).include('[data-built="backups"]').analyze()
    expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual(
      []
    )
  })
}
