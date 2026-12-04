import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S34-T04 · board 217, Data and privacy: the Owner sees Export everything, retention (at least 5 years), the
 * mailbox-deletion and audit links and where the data goes; a retention change is stored; a Helper reads.
 */
test.describe('settings · privacy', () => {
  let years: number | null = null

  test.afterAll(async () => {
    if (years !== null)
      await db.settingsEntry.update({ where: { key: 'retention' }, data: { value: { years } } })
  })

  test('Owner view and a retention change; Helper reads', async ({ page, signedInAs }) => {
    years = (
      (await db.settingsEntry.findUniqueOrThrow({ where: { key: 'retention' } })).value as {
        years: number
      }
    ).years
    await signedInAs('owner')
    await page.goto('/settings/privacy')
    const panel = page.locator('[data-built="settings-privacy"]')
    for (const t of [
      'Export everything',
      'Retention',
      'Delete data from a mailbox',
      'Audit export',
      'Where your data goes',
    ])
      await expect(panel.getByRole('heading', { name: t })).toBeVisible()
    await expect(panel.getByRole('link', { name: 'Delete mailbox data…' })).toHaveAttribute(
      'href',
      '/settings/mailboxes'
    )
    await page.waitForLoadState('networkidle')
    const select = panel.getByLabel('Retention in years')
    await expect(select.locator('option[value="4"]')).toHaveCount(0)
    await select.selectOption('6')
    await expect
      .poll(
        async () =>
          (
            (await db.settingsEntry.findUniqueOrThrow({ where: { key: 'retention' } })).value as {
              years: number
            }
          ).years
      )
      .toBe(6)
    await signedInAs('helper')
    await page.goto('/settings/privacy')
    await expect(
      page.locator('[data-built="settings-privacy"]').getByText('Owner only', { exact: true })
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start export' })).toHaveCount(0)
  })
})
