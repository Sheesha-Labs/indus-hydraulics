import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S20 · History import. Board 116 (setup): the four sources, the estimate against the one-time budget, the skip card
 * and the promises; Start needs the "no storefront deploy in the last hour" tick and creates exactly one job, then
 * opens its progress. Board 81 (setup step 3): a range creates a draft import only. Axe on both.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

const started: string[] = []

test.beforeAll(async () => {
  // A running job from an earlier run would send /history-import to its progress.
  await db.importJob.updateMany({
    where: { status: { in: ['running', 'paused'] } },
    data: { status: 'finished' },
  })
})

test.afterAll(async () => {
  await db.importStage.deleteMany({ where: { jobId: { in: started } } })
  await db.importJob.deleteMany({ where: { OR: [{ id: { in: started } }, { status: 'draft' }] } })
})

test('@b116 history import setup: sources, estimate, start', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto('/history-import')
  await expect(page.getByRole('heading', { level: 1, name: 'Bring in the history' })).toBeVisible()
  await expect(page.getByText('Settings / Data / History import')).toBeVisible()
  await expect(page.getByText('Sources', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Zoho Books' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Previous website-admin records' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'What the import never does' })).toContainText(
    'Nothing from the import emails anyone'
  )
  const estimate = page.getByRole('region', { name: 'Estimate' })
  await expect(estimate).toContainText('Counts against a separate one-time budget')
  await expect(estimate.getByRole('status')).not.toHaveText('Working out the time…', {
    timeout: 60_000,
  })
  await expect(estimate.getByRole('status')).not.toContainText('about 3 h')

  const axe = await new AxeBuilder({ page }).include('main').analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )

  const startButton = page.getByRole('button', { name: 'Start import' })
  await expect(startButton).toBeDisabled()
  await page.getByLabel('No storefront deploy or IndexNow submission in the last hour').check()
  await expect(startButton).toBeEnabled()
  const before = await db.importJob.count({ where: { status: 'running' } })
  await startButton.click()
  await page.waitForURL(/\/history-import\/[0-9a-f-]{36}$/, { timeout: 60_000 })
  const id = page.url().split('/').pop()!
  started.push(id)
  expect(await db.importJob.count({ where: { status: 'running' } })).toBe(before + 1)
  const job = await db.importJob.findUniqueOrThrow({
    where: { id },
    select: { startConfirmedAt: true, status: true },
  })
  expect(job.status).toBe('running')
  expect(job.startConfirmedAt).not.toBeNull()
  await db.importJob.update({ where: { id }, data: { status: 'finished' } })
})

test('@b81 setup step 3: a range is a draft import only', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto('/setup/history')
  await expect(page.getByText('Read the last 12 months')).toBeVisible()
  await expect(page.getByText('Recommended')).toBeVisible()
  await expect(page.locator('[data-built="setup-history"]')).not.toContainText('2–4 hours')
  await page.getByLabel(/Read the last 24 months/).check()
  await expect
    .poll(
      async () =>
        (await db.importJob.findFirst({
          where: { draftKey: 'setup' },
          select: { monthsBack: true, status: true },
        })) ?? null
    )
    .toEqual({ monthsBack: 24, status: 'draft' })
  const axe = await new AxeBuilder({ page }).analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )
  await page.getByLabel(/Start fresh/).check()
  await page.getByLabel(/Import from Zoho Books/).uncheck()
  await expect.poll(async () => db.importJob.count({ where: { draftKey: 'setup' } })).toBe(0)
})
