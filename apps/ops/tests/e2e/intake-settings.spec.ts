import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'
import { runStep } from '../support/steps'

/**
 * S19-T05 · Settings › Intake (board 235) and Visitor emails (board 236): health and the test submission through
 * the website's own outbox, the route, the values and their edit (Owner) with sign-off; the three visitor emails
 * as the visitor sees them, the editor with merge fields, the sender decision and the sent log. The Helper reads.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

let restore: { spam: unknown; template: { subjectTemplate: string; bodyTemplate: string } } | null =
  null

test.beforeAll(async () => {
  const [spam, template] = await Promise.all([
    db.settingsEntry.findUniqueOrThrow({ where: { key: 'intake.spam' }, select: { value: true } }),
    db.emailTemplate.findUniqueOrThrow({
      where: { key: 'visitor_callback_missed' },
      select: { subjectTemplate: true, bodyTemplate: true },
    }),
  ])
  restore = { spam: spam.value, template }
})

test.afterAll(async () => {
  if (!restore) return
  await db.settingsEntry.update({
    where: { key: 'intake.spam' },
    data: { value: restore.spam as never },
  })
  await db.emailTemplate.update({
    where: { key: 'visitor_callback_missed' },
    data: restore.template,
  })
})

test('@b235 health, test submission, route and the values', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto('/settings/intake')
  await expect(page.getByRole('region', { name: 'Intake health' })).toContainText(
    /Website form → Operations: (live|not reaching)/
  )
  await expect(page.getByText('Switched at the cutover (Settings › Data › Cutover).')).toBeVisible()
  const rfq = page.getByRole('region', { name: 'Website RFQ form' })
  await expect(rfq).toContainText('Creates')
  await expect(rfq.getByRole('link', { name: 'RFQ received · board 236' })).toHaveAttribute(
    'href',
    '/settings/intake/visitor-emails'
  )
  await expect(page.getByRole('region', { name: 'Call-back popup' })).toContainText(
    /From desk hours · Mon–Fri \d\d:\d\d–\d\d:\d\d Dubai/
  )
  await expect(page.getByRole('region', { name: 'Duplicates' })).toContainText(
    /within \d+ days joins/
  )

  // The test row goes through the website outbox; the local stub runs no function, so the sweep runs here.
  await page.getByRole('button', { name: 'Send a test submission' }).click()
  await expect(page.getByText('Test sent · waiting for Operations…')).toBeVisible()
  runStep('intake-sweep', 'now')
  await expect(page.getByText(/Test received at \d\d:\d\d/)).toBeVisible({ timeout: 15_000 })

  const form = page.getByRole('form', { name: 'Edit intake settings' })
  await form.getByRole('combobox', { name: 'Spam filter' }).selectOption('strict')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved · awaiting sign-off')).toBeVisible()
  await expect(rfq).toContainText('Strict')

  const axe = await new AxeBuilder({ page }).analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )
})

test('@b235 the Helper reads and cannot edit', async ({ page, signedInAs }) => {
  await signedInAs('helper')
  await page.goto('/settings/intake')
  await expect(page.getByRole('region', { name: 'Website RFQ form' })).toBeVisible()
  await expect(page.getByRole('form', { name: 'Edit intake settings' })).toHaveCount(0)
})

test('@b236 visitor emails: preview, edit with merge fields, sender, sent log', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto('/settings/intake/visitor-emails')
  await expect(page.getByRole('link', { name: 'RFQ received' })).toHaveAttribute(
    'aria-current',
    'page'
  )
  const preview = page.locator('[data-part="rendered-email"]')
  await expect(preview).toContainText('We have your request · ENQ-2026-0000')
  await expect(preview).toContainText(
    'Thank you for your request for quotation. Your reference is ENQ-2026-0000.'
  )
  await expect(preview).toContainText(
    /We will reply with a quotation or a question within \d+ working days\./
  )

  await page.getByRole('link', { name: 'We tried to call you' }).click()
  await expect(preview).toContainText('We tried to call you')
  const editor = page.getByRole('form', { name: 'Edit the email' })
  const body = editor.getByRole('textbox', { name: 'Email' })
  await body.fill('Dear {visitor_name},\n\nWe tried to call you on +971 4 000 0000.')
  await editor.getByRole('button', { name: 'Save' }).click()
  await expect(editor.getByRole('alert')).toContainText('Use {company_phone}')
  await body.fill('Dear {visitor_name},\n\nWe tried to call you on ')
  await editor.getByRole('button', { name: '{visitor_phone}' }).click()
  await editor.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved · awaiting sign-off')).toBeVisible()
  await expect(preview).toContainText('We tried to call you on +000 0000 0000')

  const sender = page.getByRole('region', { name: 'Sender' })
  await expect(sender.getByRole('radio')).toHaveCount(2)
  await expect(page.getByRole('region', { name: 'Sent log' })).toBeVisible()

  const axe = await new AxeBuilder({ page }).analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )
})
