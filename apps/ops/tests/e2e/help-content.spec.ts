import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S35-T05 · Settings › Help and tips: the Owner edits a how-to, the save confirms it and the Help panel shows
 * the new text with no deploy; a stale version is refused; a Helper reads only.
 */
test.describe.configure({ mode: 'serial' })

const SLUG = 'start-your-day-on-today'

test.describe('help-content', () => {
  let original: { title: string; body: string; signoffStatus: string } | null = null

  test.beforeAll(async () => {
    original = await db.helpArticle.findUniqueOrThrow({
      where: { slug: SLUG },
      select: { title: true, body: true, signoffStatus: true },
    })
  })
  test.afterAll(async () => {
    if (original) await db.helpArticle.update({ where: { slug: SLUG }, data: original })
  })

  test('Owner edits and confirms; Help shows it at once', async ({ page, signedInAs }) => {
    await db.helpArticle.update({ where: { slug: SLUG }, data: { signoffStatus: 'awaiting' } })
    await signedInAs('owner')
    await page.goto(`/settings/help-content?kind=how_to&article=${SLUG}`)
    const editor = page.locator('[data-built="settings-help-editor"]')
    await expect(editor).toBeVisible()
    const text = editor.getByLabel('Text')
    const edited = 'Today lists what needs you first. Edited for the e2e check.'
    await expect(async () => {
      await text.fill(edited)
      await expect(page.getByRole('button', { name: 'Save' })).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: 30_000 })
    await expect(editor.locator('[data-part="help-preview"]')).toContainText(
      'Edited for the e2e check.'
    )
    await page.getByRole('button', { name: 'Save' }).click()
    await expect
      .poll(
        async () =>
          (await db.helpArticle.findUniqueOrThrow({ where: { slug: SLUG } })).signoffStatus
      )
      .toBe('signed_off')

    await page.goto('/today')
    await page.waitForLoadState('networkidle')
    const help = page.getByRole('complementary', { name: 'Help' })
    await expect(async () => {
      await page.locator('body').press('?')
      await expect(help).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: 30_000 })
    await help
      .getByRole('button', { name: /Start your day on Today/ })
      .first()
      .click()
    await expect(help.locator('[data-part="help-article"]')).toContainText(
      'Edited for the e2e check.'
    )
  })

  test('a stale version is refused; a Helper reads only', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto(`/settings/help-content?kind=how_to&article=${SLUG}`)
    const editor = page.locator('[data-built="settings-help-editor"]')
    await expect(editor).toBeVisible()
    await db.helpArticle.update({ where: { slug: SLUG }, data: { version: { increment: 1 } } })
    await expect(async () => {
      await editor.getByLabel('Title').fill('Start your day here')
      await expect(page.getByRole('button', { name: 'Save' })).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Someone changed this article since you opened it.')).toBeVisible()

    await signedInAs('helper')
    await page.goto(`/settings/help-content?kind=tip`)
    await expect(page.locator('[data-built="settings-help-editor"]')).toBeVisible()
    await expect(page.getByText('Owner only')).toBeVisible()
    await expect(
      page.locator('[data-built="settings-help-editor"]').getByLabel('Text')
    ).toHaveAttribute('readonly', '')
  })
})
