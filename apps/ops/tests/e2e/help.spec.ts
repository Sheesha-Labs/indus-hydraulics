import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S35-T04 · board 227 and shell S06A, Help: opened with `?` or from the avatar menu, docked; the page's how-tos,
 * search, a how-to question answered from its article, the shortcuts from the registry, and the Owner's message
 * to the Helper (a task for them). The Helper has no message button. An empty state's `?help=` link opens it on
 * that article.
 */
test.describe.configure({ mode: 'serial' })

const panel = (page: import('@playwright/test').Page) =>
  page.getByRole('complementary', { name: 'Help' })

test.describe('help', () => {
  const tasks: string[] = []
  test.afterAll(async () => {
    for (const id of tasks) {
      await db.notification.deleteMany({ where: { dedupeKey: `help_request:${id}` } })
      await db.task.update({ where: { id }, data: { status: 'cancelled' } })
    }
  })

  test('Owner: open with ?, how-tos, search, ask, shortcuts and a message', async ({
    page,
    signedInAs,
  }) => {
    await signedInAs('owner')
    await page.goto('/today')
    await page.waitForLoadState('networkidle')
    await expect(async () => {
      await page.locator('body').press('?')
      await expect(panel(page)).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: 30_000 })
    const p = panel(page)
    await expect(p.getByRole('button', { name: /Start your day on Today/ })).toBeVisible()
    await expect(p.getByRole('heading', { name: 'Keyboard shortcuts' })).toBeVisible()
    await expect(p.getByText('Help and shortcuts')).toBeVisible()

    await p.getByRole('searchbox', { name: 'Search help' }).fill('withdraw quotation')
    await expect(
      p.getByRole('button', { name: /Cancel a quotation you already sent/ }).first()
    ).toBeVisible()

    await p.getByRole('searchbox', { name: 'Search help' }).fill('')
    await p.getByLabel('Ask the Assistant about the console').fill('How do I connect a mailbox?')
    await p.getByRole('button', { name: 'Ask', exact: true }).click()
    const answer = p.locator('[data-part="help-answer"]')
    await expect(answer).toContainText('Open Settings › Mailboxes')
    await expect(answer).toContainText('It cannot change anything from here.')

    const contact = (
      await db.user.findFirstOrThrow({
        where: { role: 'helper', status: 'active' },
        orderBy: { createdAt: 'asc' },
        select: { name: true },
      })
    ).name.split(/\s+/)[0]!
    await page.getByRole('button', { name: `Message ${contact}` }).click()
    await page.getByLabel('What went wrong?').fill('e2e help note: please ignore.')
    await page.getByRole('button', { name: `Message ${contact}` }).click()
    await expect(page.getByText(`Sent to ${contact}, with this page attached.`)).toBeVisible()
    const t = await db.task.findFirstOrThrow({
      where: { kind: 'help_request', notes: { startsWith: 'e2e help note' } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, notes: true },
    })
    tasks.push(t.id)
    expect(t.notes).toContain('Page: /today')

    await page.keyboard.press('Escape')
    await expect(panel(page)).toBeHidden()
  })

  test('avatar menu opens Help; an empty state link opens its article; the Helper has no message', async ({
    page,
    signedInAs,
  }) => {
    await signedInAs('owner')
    await page.goto('/enquiries')
    await page.waitForLoadState('networkidle')
    await expect(async () => {
      await page.locator('[data-part="profile-trigger"]').first().click()
      await page.getByRole('menuitem', { name: /^Help/ }).click({ timeout: 2000 })
    }).toPass({ timeout: 30_000 })
    await expect(panel(page)).toBeVisible()
    await page.keyboard.press('Escape')

    await page.goto('/today?help=forward-an-enquiry')
    await expect(panel(page).locator('[data-part="help-article"]')).toContainText(
      'Forward the client'
    )
    await expect(page).toHaveURL(/\/today$/)

    await signedInAs('helper')
    await page.goto('/today')
    await page.waitForLoadState('networkidle')
    await expect(async () => {
      await page.locator('body').press('?')
      await expect(panel(page)).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: 30_000 })
    await expect(panel(page).getByRole('heading', { name: 'On this page' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Message / })).toHaveCount(0)
  })
})
