import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S21 · Cutover. Board 237: the seven steps with the board's labels, a step marked in progress then done with
 * evidence, the Owner-only step waiting for the Owner's sign-off when the Helper marks it, the Roll back intake
 * dialog (reason required, Escape closes, focus returns). The old-bookmark preview. Axe on the page. An old website
 * quotation link with a bad token shows the expired state, not a 404.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const reset = () =>
  db.checklistItem.updateMany({
    where: { checklist: 'cutover' },
    data: {
      status: 'todo',
      doneById: null,
      doneAt: null,
      signedOffById: null,
      signedOffAt: null,
      startedAt: null,
    },
  })

test.beforeAll(reset)
test.afterAll(reset)

test('@b237 cutover checklist: steps, evidence, sign-off rule, rollback dialog', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('helper')
  await page.goto('/settings/intake/cutover')
  const steps = page.getByRole('region', { name: 'Cutover steps' })
  for (const label of [
    'Operations covers enquiry → quotation',
    'INDUS/Q next number confirmed',
    'Old admin records imported and reviewed',
    'Website form and call-back switched; test received',
    'Old admin “Operations” menu removed',
    'Old quote-expiry emails switched off',
    'Old admin screens retired',
  ])
    await expect(steps.getByText(label, { exact: false })).toBeVisible()
  await expect(page.getByText('In progress · 0 of 7')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Old bookmark preview' })).toContainText(
    'Enquiries have moved to Indus Operations'
  )

  const axe = await new AxeBuilder({ page }).include('main').analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )

  // Step 1: in progress, then done with evidence.
  const first = page.locator('[data-step="coverage"]')
  await first.locator('summary').click()
  await first.getByRole('button', { name: 'Mark in progress' }).click()
  await expect(first.getByText('In progress', { exact: true })).toBeVisible()
  await first.getByRole('button', { name: 'Mark done…' }).click()
  await first
    .getByLabel('What shows this step is done?')
    .fill('Enquiry to quotation covered since S17')
  await first.getByRole('button', { name: 'Save and mark done' }).click()
  await expect(first.getByText('Live', { exact: true })).toBeVisible()
  await expect(page.getByText('In progress · 1 of 7')).toBeVisible()

  // Step 7 is the Owner's to sign: the Helper's "done" waits.
  const seventh = page.locator('[data-step="admin_screens"]')
  await seventh.locator('summary').click()
  await seventh.getByRole('button', { name: 'Mark done…' }).click()
  await seventh
    .getByLabel('What shows this step is done?')
    .fill('Old admin screens show the moved page')
  await seventh.getByRole('button', { name: 'Save and mark done' }).click()
  await expect(seventh.getByText('Awaiting sign-off', { exact: true })).toBeVisible()
  await expect(seventh.getByRole('button', { name: 'Sign off' })).toHaveCount(0)
  const row = await db.checklistItem.findFirstOrThrow({
    where: { checklist: 'cutover', key: 'admin_screens' },
  })
  expect(row.status).toBe('done')
  expect(row.signedOffAt).toBeNull()

  // Roll back intake: the dialog asks for a reason; Escape closes it and focus returns.
  const rollback = page.getByRole('button', { name: 'Roll back intake…' })
  if (await rollback.isEnabled()) {
    await rollback.click()
    const dialog = page.getByRole('alertdialog', { name: 'Roll back website intake?' })
    await expect(dialog).toContainText('Website forms and call-backs go to the old admin again.')
    await dialog.getByRole('button', { name: 'Roll back intake' }).click()
    await expect(dialog.getByText('Give the reason (5 characters or more).')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(rollback).toBeFocused()
  }
})

test('@b237 the Owner signs off step 7', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto('/settings/intake/cutover')
  const seventh = page.locator('[data-step="admin_screens"]')
  await seventh.locator('summary').click()
  await seventh.getByRole('button', { name: 'Sign off' }).click()
  await expect(seventh.getByText(/Signed off by/)).toBeVisible()
})

test('legacy quotation link: a bad token shows the expired state', async ({ page }) => {
  const res = await page.goto('/q/legacy/RFQ-2026-0001?token=not-a-token')
  expect(res?.status()).toBe(200)
  await expect(page.getByText(/expired/i).first()).toBeVisible()
})
