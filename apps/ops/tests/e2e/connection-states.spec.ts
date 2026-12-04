import { opsDb as db } from '@indus/ops-db'
import type { Page } from '@playwright/test'
import { expect, test } from '../signed-in'

/**
 * S36-T01 · board 220, connection states: with the AI circuit open, every page carries "Reading is delayed;
 * nothing is lost." (as the top banner or under "+n more") and the pill reads "Reading delayed"; with Zoho failing
 * the red banner quotes Zoho's words, and only the Owner gets Reconnect Zoho. Reads are cached for 15 s, so the
 * spec reloads until the state shows.
 */
test.describe.configure({ mode: 'serial' })

const CLOSED = {
  state: 'closed',
  openedAt: null,
  lastFailureAt: null,
  lastFailureCode: null,
  consecutiveFailures: 0,
  nextProbeAt: null,
}

/** Every notice on the page: the banner and the "+n more" list. */
async function notices(page: Page): Promise<string> {
  const more = page.getByRole('button', { name: /^\+\d+ more$/ })
  if (await more.count()) await more.first().click()
  const text = (
    await page
      .locator('[data-part="banner-slot"], [aria-label="More system notices"]')
      .allInnerTexts()
  ).join(' ')
  if (await more.count()) await page.keyboard.press('Escape')
  return text
}

test.describe('connection states', () => {
  test.afterAll(async () => {
    await db.providerCircuit.update({ where: { provider: 'anthropic' }, data: CLOSED })
    await db.integrationConnection.updateMany({
      where: { provider: 'zoho_books' },
      data: { status: 'not_connected', lastError: null },
    })
  })

  test('AI service down: the delay banner on Today, Review and Mail; the pill says so', async ({
    page,
    signedInAs,
  }) => {
    await db.providerCircuit.update({
      where: { provider: 'anthropic' },
      data: {
        state: 'open',
        openedAt: new Date(),
        lastFailureAt: new Date(),
        lastFailureCode: '529',
        consecutiveFailures: 1,
        nextProbeAt: new Date(Date.now() + 120_000),
      },
    })
    await signedInAs('owner')
    for (const path of ['/today', '/review', '/mail/inbox']) {
      await expect(async () => {
        await page.goto(path)
        expect(await notices(page)).toContain('Reading is delayed; nothing is lost.')
      }).toPass({ timeout: 40_000 })
    }
    await expect(page.locator('[data-part="sidebar"]')).toContainText('Reading delayed')
  })

  test('Zoho failing: Zoho’s words in the red banner; Reconnect for the Owner only', async ({
    page,
    signedInAs,
  }) => {
    await db.providerCircuit.update({ where: { provider: 'anthropic' }, data: CLOSED })
    await db.integrationConnection.upsert({
      where: { provider: 'zoho_books' },
      create: {
        provider: 'zoho_books',
        status: 'error',
        lastError: 'invalid oauth token',
        lastSyncAt: new Date(Date.now() - 3_600_000),
      },
      update: {
        status: 'error',
        lastError: 'invalid oauth token',
        lastSyncAt: new Date(Date.now() - 3_600_000),
      },
    })
    await signedInAs('owner')
    await expect(async () => {
      await page.goto('/today')
      await expect(page.locator('[data-part="banner-slot"]').first()).toContainText(
        'Zoho says: “invalid oauth token”',
        { timeout: 3000 }
      )
    }).toPass({ timeout: 40_000 })
    await expect(
      page
        .locator('[data-part="banner-slot"]')
        .first()
        .getByRole('link', { name: 'Reconnect Zoho' })
    ).toBeVisible()

    await signedInAs('helper')
    await page.goto('/today')
    await expect(page.locator('[data-part="banner-slot"]').first()).toContainText(
      'Zoho Books sync failing'
    )
    await expect(page.getByRole('link', { name: 'Reconnect Zoho' })).toHaveCount(0)
  })
})
