import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'
import { clearWalkthrough, seedWalkthrough } from '../support/walkthrough-world'

/**
 * S35-T01 · board 224, the first hour: with a walk-through running, the Owner's Today is the first-day guide —
 * Try it now with the picked email marked, the walk-through's four steps from data, the history import and what
 * the Assistant will do. Closing the walk-through closes its dry-run enquiry and Today returns to normal. The
 * Helper never sees the guide.
 */
test.describe.configure({ mode: 'serial' })

test.describe('today · first hour', () => {
  let seeded: Awaited<ReturnType<typeof seedWalkthrough>> | null = null

  test.beforeAll(async () => {
    seeded = await seedWalkthrough()
  })

  test.afterAll(async () => {
    await clearWalkthrough(seeded)
  })

  test('Owner sees the guide; the Helper does not; closing the walk-through returns Today', async ({
    page,
    signedInAs,
  }) => {
    await signedInAs('owner')
    await page.goto('/today')
    const guide = page.locator('[data-built="today-first-hour"]')
    await expect(guide).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(/· first day$/)).toBeVisible()
    const try_ = guide.locator('[data-part="try-it-now"]')
    await expect(try_.getByText('Forward any client enquiry to the console')).toBeVisible()
    await expect(try_.getByText('In the walk-through')).toHaveCount(1)
    const walk = guide.locator('[data-part="walkthrough"]')
    await expect(walk.getByText(`Walk-through · ${seeded!.ref}`)).toBeVisible()
    await expect(walk.getByText(/Created the enquiry from/)).toBeVisible()
    await expect(walk.getByText(/Your turn: approve the first RFQ/)).toBeVisible()
    await expect(page.getByText('Bringing in your history')).toBeVisible()
    await expect(page.getByText('What the Assistant will do for you')).toBeVisible()

    await signedInAs('helper')
    await page.goto('/today')
    await expect(page.locator('[data-built="today-first-hour"]')).toHaveCount(0)

    await signedInAs('owner')
    await page.goto('/today')
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: 'Close the walk-through' }).click()
    await expect(page.locator('[data-built="today-first-hour"]')).toHaveCount(0)
    const e = await db.enquiry.findUniqueOrThrow({ where: { id: seeded!.enquiryId } })
    expect(e.closedAt).not.toBeNull()
    expect(e.closeNote).toBe('First-day walk-through')
  })
})
