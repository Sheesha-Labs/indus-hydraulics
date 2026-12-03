import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'
import type { StatesWorldOut } from '../support/intake-world'
import { runStep } from '../support/steps'

/**
 * S19-T06 · board 238, each state in its owner screen: message with no lines, obvious spam (and "Not spam"),
 * attachment refused, RFQ and call-back merged, call-back on a holiday, and "form not reaching Operations" as the
 * one shell banner with its action and the roll-back note.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

const tag = `s19t${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'e2e-s19')
let w: StatesWorldOut

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-states.json`)
  writeFileSync(file, JSON.stringify({ tag }))
  w = runStep('states-world', file) as unknown as StatesWorldOut
})

test.afterAll(() => {
  runStep('intake-health', 'up')
  runStep('intake-route', 'admin')
})

test('@b238 message with no lines (233)', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/mail/website/${w.noLines}`)
  await expect(page.getByRole('region', { name: 'Lines' })).toContainText(
    'No lines in this request'
  )
  await expect(page.getByRole('region', { name: 'Lines' })).toContainText(
    'The Assistant drafted a question asking for part numbers or nameplate photos.'
  )
})

test('@b238 attachment refused (233)', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/mail/website/${w.refused}`)
  await expect(page.getByRole('region', { name: 'Submission' })).toContainText(
    'drawings.zip, 48 MB · over the 20 MB limit.'
  )
  await expect(page.getByRole('region', { name: 'Submission' })).toContainText(
    'The acknowledgement asks for it by email.'
  )
})

test('@b238 RFQ and call-back in minutes (233 · 234)', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/mail/website/${w.mergedRfq}`)
  await expect(page.getByRole('region', { name: 'Submission' })).toContainText(
    `Merged: the call-back is attached to ${w.mergedRef} and the call opens the enquiry.`
  )
  await page.goto(`/callbacks?tab=open&item=${w.mergedCallback}`)
  await expect(page.getByRole('region', { name: 'Call-back', exact: true })).toContainText(
    `Merged: the call-back is attached to ${w.mergedRef} and the call opens the enquiry.`
  )
})

test('@b238 call-back on a holiday (234)', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto('/callbacks?tab=open')
  await expect(page.getByRole('row', { name: new RegExp(`Holiday Test ${tag}`) })).toContainText(
    /Due \w{3} \d\d:\d\d/
  )
})

test('@b238 obvious spam: collapsed, then "Not spam" (233)', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto('/mail/website')
  const group = page.locator('details', { hasText: 'Auto-closed spam' })
  await expect(group.locator('summary')).toContainText(/Auto-closed spam · \d+ this week · Show/)
  await group.locator('summary').click()
  await group.getByRole('button', { name: `Not spam: Marketer Test ${tag}` }).click()
  await expect(page.getByText(/Restored · ENQ-\d{4}-\d{4}/)).toBeVisible({ timeout: 30_000 })
  const sub = await db.websiteSubmission.findUniqueOrThrow({
    where: { id: w.spam },
    select: { status: true },
  })
  expect(sub.status).toBe('enquiry_created')
})

test('@b238 form not reaching Operations: one banner, one action, the roll-back note', async ({
  page,
  signedInAs,
}) => {
  runStep('intake-health', 'down')
  await signedInAs('owner')
  await page.goto('/today')
  // One banner (C23): the most severe on top, the rest behind "+n more". Local fixture mailboxes are behind on
  // sync, which outranks this one, so it may be in the list.
  const text = page.getByText('Website forms are not reaching Operations.')
  if (!(await text.first().isVisible()))
    await page.getByRole('button', { name: /^\+\d+ more$/ }).click()
  await expect(text.first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Send a test submission' }).first()).toHaveAttribute(
    'href',
    '/settings/intake'
  )
  await page.goto('/settings/intake')
  await expect(page.getByRole('region', { name: 'Intake health' })).toContainText(
    'Website form → Operations: not reaching'
  )
  await page.getByText('How to roll back').click()
  await expect(page.getByText(/the website route goes back to admin/)).toBeVisible()
  runStep('intake-health', 'up')
})
