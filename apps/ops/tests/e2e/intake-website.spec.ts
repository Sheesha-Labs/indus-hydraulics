import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '../signed-in'
import type { IntakeWorldOut } from '../support/intake-world'
import { runStep } from '../support/steps'

/**
 * S19-T03 · Website RFQ arriving (board 233) on the intake world: the Mail rail's Website folder, the folder with
 * spam collapsed, and one RFQ — the submission as sent, its lines, what the Assistant did (new client, the
 * enquiry, the acknowledgement skipped in the dark run) and the one way on: Open ENQ-….
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

const tag = `s19w${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'e2e-s19')
let w: IntakeWorldOut

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(file, JSON.stringify({ tag, route: 'both' }))
  w = runStep('intake-world', file) as unknown as IntakeWorldOut
  const req = join(dir, `${tag}-ack.json`)
  writeFileSync(req, JSON.stringify(w.ackRequest))
  runStep('action', req)
})

test.afterAll(() => {
  runStep('intake-route', 'admin')
})

test('@b233 the Website folder lists the RFQ and keeps spam collapsed', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto('/mail/all')
  await expect(page.getByRole('link', { name: /Website forms/ })).toBeVisible()
  await page.getByRole('link', { name: /Website forms/ }).click()
  await expect(page).toHaveURL(/\/mail\/website$/)
  const row = page.getByRole('link', { name: new RegExp(`Sample Client LLC ${tag}`) })
  await expect(row).toBeVisible()
  await expect(row).toContainText(w.enquiryRef)
  const spam = page.locator('details', { hasText: 'Auto-closed spam' })
  await expect(spam.locator('summary')).toContainText(/Auto-closed spam · \d+ this week · Show/)
  await expect(spam.getByRole('link', { name: /Marketer/ })).toBeHidden()
  await spam.locator('summary').click()
  await expect(spam.getByRole('link', { name: /Marketer/ }).first()).toBeVisible()
})

test('@b233 one website RFQ: the submission, its lines, what the Assistant did', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/mail/website/${w.submissionId}`)
  await expect(
    page.getByRole('heading', { level: 1, name: 'RFQ from indushydraulics.com' })
  ).toBeVisible()
  const open = page.getByRole('link', { name: `Open ${w.enquiryRef}` })
  await expect(open).toHaveAttribute('href', `/enquiries/${w.enquiryRef}`)

  const sub = page.getByRole('region', { name: 'Submission' })
  await expect(sub).toContainText(
    'From /products/hydraulic-hoses · market page Oman · campaign: none'
  )
  await expect(sub).toContainText(`buyer@${tag}.example.test`)
  await expect(sub).toContainText('Please quote the items below for a workboat refit.')

  const lines = page.getByRole('region', { name: 'Lines' }).getByRole('listitem')
  await expect(lines).toHaveCount(4)
  await expect(lines.first()).toContainText('IH-HO-2SN-08')
  await expect(lines.first()).toContainText('50 m')
  await expect(lines.first()).toContainText('Not quoted before')

  const did = page.getByRole('region', { name: 'What the Assistant did' })
  await expect(did).toContainText(`Matched client: new · created Sample Client LLC ${tag}`)
  await expect(did).toContainText(`Created ${w.enquiryRef} · source Website`)
  await expect(did).toContainText(
    "Acknowledgement skipped: the website's email already acknowledged (route both)"
  )
  await expect(page.getByRole('region', { name: 'Next' })).toContainText(
    'trade groups and RFQs (134)'
  )

  const axe = await new AxeBuilder({ page }).analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )
})

test('@b233 a spam submission says so and offers no enquiry', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/mail/website/${w.spamId}`)
  await expect(page.getByRole('status')).toContainText('Closed as spam, not acknowledged')
  await expect(page.getByRole('link', { name: /^Open ENQ-/ })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'What the Assistant did' })).toContainText(
    'Closed as spam'
  )
})
