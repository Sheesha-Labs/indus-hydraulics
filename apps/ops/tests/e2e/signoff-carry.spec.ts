import { opsDb as db, PrismaClient } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S37-T06 · Settings home: the Owner carries an awaiting default with a note and a review date; it leaves the
 * awaiting list and shows under Carried with the review date; the CSV lists it. A carried row is restored afterwards.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const KEY = 'backup.policy'

test.afterAll(async () => {
  const su = new PrismaClient({
    datasourceUrl: 'postgresql://postgres:postgres@localhost:54329/ops_s04',
  })
  await su.$executeRawUnsafe(
    `UPDATE ops.settings_entry SET "signoffStatus" = 'awaiting', "signoffNote" = NULL, "signoffReviewOn" = NULL, "signoffCarriedById" = NULL WHERE key = $1`,
    KEY
  )
  await su.$disconnect()
})

test('@s37 carry an awaiting default; it shows under Carried and in the CSV', async ({
  page,
  signedInAs,
}) => {
  await db.settingsEntry.update({ where: { key: KEY }, data: { signoffStatus: 'awaiting' } })
  await signedInAs('owner')
  await page.goto('/settings')
  const list = page.locator('[data-part="awaiting-signoff"]')
  await expect(list).toBeVisible({ timeout: 30_000 })
  const label = 'Backups: deleted-object retention and restore drill interval'
  const row = list.locator('li').filter({ hasText: label }).first()
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: `Carry ${label}` }).click()
  const form = list.locator('[data-part="carry-form"]')
  await form.getByLabel('Why carried').fill('Decide after the first restore drill')
  await form.getByRole('button', { name: 'Carry', exact: true }).click()
  const carried = page.locator('[data-part="carried-signoff"]')
  await expect(carried).toContainText(label, { timeout: 15_000 })
  await expect(carried).toContainText('review on')
  await expect(
    list
      .locator('li')
      .filter({ hasText: label })
      .getByRole('button', { name: /^Confirm/ })
  ).toHaveCount(0)
  const row2 = await db.settingsEntry.findUniqueOrThrow({ where: { key: KEY } })
  expect(row2.signoffStatus).toBe('carried')
  const csv = await page.request.get('/api/settings/signoff/export')
  expect(csv.status()).toBe(200)
  expect(await csv.text()).toContain(`carried,`)
})

test('@s37 the Helper cannot export the sign-off list', async ({ page, signedInAs }) => {
  await signedInAs('helper')
  const res = await page.request.get('/api/settings/signoff/export')
  expect(res.status()).toBe(403)
})
