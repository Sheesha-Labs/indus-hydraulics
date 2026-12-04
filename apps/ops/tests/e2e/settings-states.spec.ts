import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S34-T05 · board 219, settings states: leaving with unsaved changes asks first (Stay keeps them); a save from a
 * page opened before someone else's save is refused and the changes stay; the integrations page shows six cards.
 */
test.describe('settings · states', () => {
  let original: unknown = null

  test.afterAll(async () => {
    if (original !== null)
      await db.settingsEntry.update({
        where: { key: 'pricing.defaults' },
        data: { value: original as never },
      })
  })

  test('leave guard and version conflict', async ({ page, context, signedInAs }) => {
    original = (await db.settingsEntry.findUniqueOrThrow({ where: { key: 'pricing.defaults' } }))
      .value
    await signedInAs('owner')
    await page.goto('/settings/pricing')
    await page.waitForLoadState('networkidle')
    const guard = page.locator('[data-built="settings-pricing"]').getByLabel('Price guard')
    const was = Number(await guard.inputValue())
    const save = page.getByRole('button', { name: /^Save · 1 change$/ })
    await expect(async () => {
      await guard.fill(String(was + 2))
      await expect(save).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    await page.getByRole('link', { name: 'Offer terms' }).click()
    const dialog = page.getByRole('alertdialog', { name: 'Leave without saving?' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Stay' }).click()
    await expect(page).toHaveURL(/\/settings\/pricing$/)
    await expect(guard).toHaveValue(String(was + 2))

    // Someone else saves first, in another tab.
    const other = await context.newPage()
    await other.goto('/settings/pricing')
    await other.waitForLoadState('networkidle')
    const g2 = other.locator('[data-built="settings-pricing"]').getByLabel('Price guard')
    const s2 = other.getByRole('button', { name: /^Save · 1 change$/ })
    await expect(async () => {
      await g2.fill(String(was + 3))
      await expect(s2).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    await s2.click()
    await expect(other.getByRole('button', { name: /^Save ·/ })).toHaveCount(0)
    await other.close()

    await save.click()
    await expect(page.getByText(/changed|since you opened|Reload/i).first()).toBeVisible()
    await expect(guard).toHaveValue(String(was + 2))
  })

  test('integrations shows six connections', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto('/settings/integrations')
    await expect(page.locator('[data-part="integration-cards"] > li')).toHaveCount(6)
    for (const n of [
      'Google Workspace',
      'Zoho Books',
      'Website',
      'FX source',
      'Anthropic',
      'Resend',
    ])
      await expect(
        page.locator('[data-part="integration-cards"]').getByText(n, { exact: true })
      ).toBeVisible()
  })
})
