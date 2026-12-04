import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S30-T01 · board 180, notifications panel: a raised notification shows on the bell and in Needs you with its one
 * action; following it marks it read; once resolved it leaves Needs you and shows greyed as Resolved on the
 * full page.
 */
test.describe('notifications panel', () => {
  const key = `e2e-notify-${Date.now()}`
  const title = `Example check ${Date.now().toString().slice(-6)}`

  test.afterAll(async () => {
    await db.notification.deleteMany({ where: { dedupeKey: key } })
  })

  test('raise, open, follow, resolve', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    const owner = await db.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    await db.notification.create({
      data: {
        userId: owner.id,
        event: 'po_received',
        severity: 'warning',
        title,
        body: 'Check it against the quotation.',
        dedupeKey: key,
        actionUrl: '/review',
        channels: ['in_app'],
      },
    })
    await page.goto('/today')
    const bell = page.getByRole('button', { name: /^Notifications, \d+\+? unread$/ })
    await expect(bell).toBeVisible()
    await bell.click()
    const panel = page.getByRole('dialog', { name: 'Notifications' })
    await expect(panel).toBeVisible()
    await panel.getByRole('tab', { name: /^Needs you/ }).click()
    const row = panel.getByRole('link', { name: title })
    await expect(row).toBeVisible({ timeout: 15_000 })
    await expect(panel.getByRole('link', { name: 'Review', exact: true }).first()).toBeVisible()
    await row.click()
    await expect(page).toHaveURL(/\/review/)
    await expect
      .poll(
        async () => (await db.notification.findFirstOrThrow({ where: { dedupeKey: key } })).readAt
      )
      .not.toBeNull()

    await db.notification.updateMany({
      where: { dedupeKey: key },
      data: { resolvedAt: new Date(), resolvedReason: 'po_check_decided' },
    })
    await page.goto('/notifications?tab=needs_you')
    await expect(page.locator('[data-built="notifications"]')).toBeVisible()
    await expect(page.getByRole('link', { name: title })).toHaveCount(0)
    await page.goto('/notifications')
    await expect(page.getByRole('link', { name: title })).toBeVisible()
    await expect(page.getByText('Resolved · Check it against the quotation.')).toBeVisible()
  })
})
