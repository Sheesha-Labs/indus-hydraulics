import { opsDb as db } from '@indus/ops-db'
import { TIP_KEYS } from '@indus/ops-core'
import { DEMO_EMAILS, expect, test } from '../signed-in'

/**
 * S35-T03 · board 226, guided tips: the first time the Autopilot level control is on screen the Owner sees its
 * tip, one at a time; "Got it" records it for good; Escape hides it for this session only; Settings › Show
 * tips again brings it back once.
 */
test.describe.configure({ mode: 'serial' })

const TIP = /This is how much the Assistant may do on its own/

async function ownerId() {
  return (
    await db.user.findFirstOrThrow({ where: { email: DEMO_EMAILS.owner }, select: { id: true } })
  ).id
}
const rows = async () =>
  (
    await db.tipState.findMany({
      where: { userId: await ownerId(), tipKey: { in: [...TIP_KEYS] } },
      select: { tipKey: true },
    })
  ).map((r) => r.tipKey)

test.describe('guided tips', () => {
  test.beforeEach(async () => {
    // Only the tips: welcome.seen shares the table.
    await db.tipState.deleteMany({
      where: { userId: await ownerId(), tipKey: { in: [...TIP_KEYS] } },
    })
  })
  test.afterAll(async () => {
    // Leave the Owner as every other spec expects: tips dismissed.
    const userId = await ownerId()
    await db.tipState.createMany({
      data: ['proposal_card', 'why_link', 'undo_toast', 'autopilot_level', 'confidence_chip'].map(
        (tipKey) => ({
          userId,
          tipKey,
        })
      ),
      skipDuplicates: true,
    })
  })

  test('Got it records the tip; it does not come back', async ({ page, signedInAs }) => {
    await signedInAs('owner', { tips: true })
    await page.goto('/assistant/autopilot')
    const tip = page.locator('[data-part="tip"]')
    await expect(tip).toHaveCount(1)
    await expect(tip).toContainText(TIP)
    await expect(tip.locator('b').first()).toBeVisible()
    await tip.getByRole('button', { name: 'Got it' }).click()
    await expect(page.locator('[data-part="tip"]').filter({ hasText: TIP })).toHaveCount(0)
    await expect.poll(rows, { timeout: 15_000 }).toContain('autopilot_level')
    await page.reload()
    await page.waitForLoadState('networkidle')
    await expect(page.locator('[data-part="tip"]').filter({ hasText: TIP })).toHaveCount(0)
  })

  test('Escape hides it for the session only; Show tips again brings it back', async ({
    page,
    signedInAs,
  }) => {
    await signedInAs('owner', { tips: true })
    await page.goto('/assistant/autopilot')
    await expect(page.locator('[data-part="tip"]')).toContainText(TIP)
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-part="tip"]').filter({ hasText: TIP })).toHaveCount(0)
    expect(await rows()).not.toContain('autopilot_level')

    // Dismiss it for good, then ask for tips again from Settings.
    await page.reload()
    await page.locator('[data-part="tip"]').getByRole('button', { name: 'Got it' }).click()
    await expect.poll(rows, { timeout: 15_000 }).toContain('autopilot_level')
    await page.goto('/settings/tips')
    await page.waitForLoadState('networkidle')
    // A click before hydration does nothing: retry until the reset lands.
    await expect(async () => {
      await page.getByRole('button', { name: 'Show tips again' }).click()
      await expect.poll(rows, { timeout: 3_000 }).toEqual([])
    }).toPass({ timeout: 30_000 })
    // The first-run welcome is not a tip: it stays seen.
    expect(
      await db.tipState.count({ where: { userId: await ownerId(), tipKey: 'welcome.seen' } })
    ).toBe(1)
    await page.goto('/assistant/autopilot')
    await expect(page.locator('[data-part="tip"]')).toContainText(TIP)
  })
})
