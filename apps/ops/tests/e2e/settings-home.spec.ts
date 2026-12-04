import { opsDb as db, PrismaClient } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S34-T01 · board 212, Settings home: nine status cards; the Owner confirms an awaiting value in place and it
 * leaves the list; a value links to its field; Other rules renders a generated form; a Helper sees no sign-off
 * list and reads the rules.
 */
test.describe('settings · home', () => {
  let presetId = ''

  test.afterAll(async () => {
    if (!presetId) return
    const su = new PrismaClient({
      datasourceUrl:
        process.env.OPS_E2E_SUPER_URL ?? 'postgresql://postgres:postgres@localhost:54329/ops_s04',
    })
    await su.$executeRawUnsafe(
      `UPDATE ops.terms_clause SET "signoffStatus" = 'awaiting', "signedOffById" = NULL, "signedOffAt" = NULL WHERE id = $1::uuid`,
      presetId
    )
    await su.$disconnect()
  })

  test('status cards, confirm in place, link to the field', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto('/settings')
    const main = page.locator('main#content [data-built="settings-home"]')
    await expect(main.locator('[data-part="settings-status"] li')).toHaveCount(9)
    // The first offer-terms clause in the list's order (the area shows its first six).
    const first = await db.signoffAwaiting.findFirst({
      where: { sourceTable: 'terms_clause' },
      orderBy: { label: 'asc' },
      select: { rowKey: true, label: true },
    })
    test.skip(!first, 'no awaiting offer-terms clause on this database')
    const row = { id: first!.rowKey, name: first!.label }
    presetId = row.id
    const list = main.locator('[data-part="awaiting-signoff"]')
    await expect(list).toBeVisible()
    const button = list.getByRole('button', { name: `Confirm ${row!.name}` })
    await expect(button).toBeVisible()
    await button.click()
    await expect(list.getByRole('button', { name: `Confirm ${row!.name}` })).toHaveCount(0)
    expect(
      (await db.termsClause.findUniqueOrThrow({ where: { id: presetId } })).signoffStatus
    ).toBe('signed_off')
    await main
      .locator('[data-part="settings-status"]')
      .getByRole('link', { name: /Selling/ })
      .click()
    await expect(page).toHaveURL(/\/settings\/pricing$/)
  })

  test('Other rules renders generated forms; a Helper reads only', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto('/settings/rules#tenders')
    const tenders = page.locator('section#tenders[data-part="rule"]')
    await expect(tenders).toBeVisible()
    await expect(tenders.getByLabel('Submission lead working days')).toBeVisible()
    await expect(tenders.getByRole('button', { name: 'Save' })).toBeVisible()
    await signedInAs('helper')
    await page.goto('/settings/rules')
    await expect(page.locator('section#tenders').getByText('Owner only')).toBeVisible()
    await expect(page.locator('section#tenders').getByRole('button', { name: 'Save' })).toHaveCount(
      0
    )
    await page.goto('/settings')
    await expect(page.locator('[data-part="awaiting-signoff"]')).toHaveCount(0)
  })
})
