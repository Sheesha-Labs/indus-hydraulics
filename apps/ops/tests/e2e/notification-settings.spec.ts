import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S30-T02 · board 181, notification settings: the drawn defaults with the safety alerts locked on; Save appears
 * in the header only while something is changed, and the change is stored. Push: the service worker, the
 * manifest and the icon are served without a session; the settings page still needs one.
 */
test.describe('notification settings', () => {
  test('locked safety alerts, Save when dirty, stored', async ({ page, signedInAs }) => {
    await signedInAs('helper')
    await page.goto('/settings/notifications')
    const main = page.locator('main#content')
    await expect(main.locator('[data-built="notification-settings"]')).toBeVisible()
    await expect(main.getByText('Bank-detail change · always on')).toBeVisible()
    const lockedOff = main.getByRole('checkbox', { name: 'Bank-detail change: Off' })
    await expect(lockedOff).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)

    const box = main.getByRole('checkbox', { name: 'Supplier late: Email' })
    const was = await box.isChecked()
    await box.click()
    const save = page.getByRole('button', { name: 'Save', exact: true })
    await expect(save).toBeVisible()
    await save.click()
    await expect(page.getByText('Saved')).toBeVisible()
    const helper = await db.user.findUniqueOrThrow({
      where: { email: process.env.OPS_E2E_HELPER_EMAIL ?? 'helper@example.test' },
    })
    const row = await db.notificationPreference.findUnique({
      where: { userId_event: { userId: helper.id, event: 'supplier_late' } },
    })
    expect(row?.channels.includes('email')).toBe(!was)
    // Put it back.
    await main.getByRole('checkbox', { name: 'Supplier late: Email' }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Saved')).toBeVisible()
  })
})

test.describe('push', () => {
  test('the service worker, manifest and icon are public; settings is not', async ({ request }) => {
    const sw = await request.get('/sw.js', { maxRedirects: 0 })
    expect(sw.status()).toBe(200)
    expect(await sw.text()).toContain("addEventListener('push'")
    const manifest = await request.get('/manifest.webmanifest', { maxRedirects: 0 })
    expect(manifest.status()).toBe(200)
    expect(await manifest.json()).toMatchObject({ name: 'Indus Operations', start_url: '/today' })
    expect((await request.get('/icon.svg', { maxRedirects: 0 })).status()).toBe(200)
    const settings = await request.get('/settings/notifications', { maxRedirects: 0 })
    expect([302, 303, 307]).toContain(settings.status())
  })
})
