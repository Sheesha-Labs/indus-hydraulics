import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S34-T02 · board 215, Pricing, VAT and FX: the Owner changes the price guard, Save appears in the header and the
 * value is stored; the Helper reads the page with "Owner only" and no Save.
 */
test.describe('settings · pricing', () => {
  let original: unknown = null

  test.afterAll(async () => {
    if (original !== null)
      await db.settingsEntry.update({
        where: { key: 'pricing.defaults' },
        data: { value: original as never },
      })
  })

  test('Owner edits and saves; Helper reads', async ({ page, signedInAs }) => {
    original = (await db.settingsEntry.findUniqueOrThrow({ where: { key: 'pricing.defaults' } }))
      .value
    await signedInAs('owner')
    await page.goto('/settings/pricing')
    const form = page.locator('[data-built="settings-pricing"]')
    await expect(form.getByText('Landed-cost defaults · only when no data')).toBeVisible()
    await expect(form.getByText('Export: zero-rated')).toBeVisible()
    await page.waitForLoadState('networkidle')
    const guard = form.getByLabel('Price guard')
    const was = Number(await guard.inputValue())
    const save = page.getByRole('button', { name: /^Save · 1 change$/ })
    // Typing before hydration is reset by React: retry until the form has taken the edit.
    await expect(async () => {
      await guard.fill(String(was + 1))
      await expect(save).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    await save.click()
    await expect(page.getByRole('button', { name: /^Save ·/ })).toHaveCount(0)
    await expect
      .poll(
        async () =>
          (
            (await db.settingsEntry.findUniqueOrThrow({ where: { key: 'pricing.defaults' } }))
              .value as { priceGuardPct: number }
          ).priceGuardPct
      )
      .toBe(was + 1)
    await signedInAs('helper')
    await page.goto('/settings/pricing')
    await expect(page.getByText('Owner only')).toBeVisible()
    await expect(
      page.locator('[data-built="settings-pricing"]').getByLabel('Price guard')
    ).toHaveAttribute('readonly', '')
  })
})
