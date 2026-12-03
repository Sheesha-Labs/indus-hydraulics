import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import { DEMO_EMAILS, expect, test } from '../signed-in'
import type { CallbackWorldOut } from '../support/intake-world'
import { runStep } from '../support/steps'

/**
 * S19-T04 · the call-back queue (board 234) on the call-back world: the tabs and counts, the promise per row
 * (18 min left, overdue in the bad tone, an after-hours opening time, an outcome), Call, then "spoke" with a note
 * and "becomes a lead"; the "After the call" card the Assistant drafts; Today's row.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

const tag = `s19q${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'e2e-s19')
let w: CallbackWorldOut

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-callbacks.json`)
  writeFileSync(file, JSON.stringify({ tag }))
  w = runStep('callback-world', file) as unknown as CallbackWorldOut
})

test.afterAll(async () => {
  runStep('intake-route', 'admin')
  await db.mailbox.updateMany({
    where: { address: `sales-${tag}@example.test`, role: 'client' },
    data: { role: 'personal' },
  })
})

test('@b234 the queue: tabs, promises, overdue tone, Today row', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto('/callbacks')
  await expect(page.getByRole('heading', { level: 1, name: 'Call-back queue' })).toBeVisible()
  await expect(page.getByText(/Desk hours Mon–Fri \d\d:\d\d–\d\d:\d\d Dubai/)).toBeVisible()
  await expect(page.getByRole('link', { name: /^Open \d+$/ })).toHaveAttribute(
    'aria-current',
    'page'
  )

  const row = (name: string) => page.getByRole('row', { name: new RegExp(`${name} Test ${tag}`) })
  await expect(row('Hamad')).toContainText(/1[6-9] min left/)
  await expect(row('Ravi')).toContainText(/Overdue [3-6] min/)
  await expect(row('Ravi')).toHaveAttribute('data-tone', 'bad')
  await expect(row('Peter')).toContainText(/Due \w{3} \d\d:\d\d/)
  await expect(row('Hamad').getByRole('link', { name: /^Call / })).toHaveAttribute(
    'href',
    /^tel:\+9715/
  )

  await page.getByRole('link', { name: 'Lead' }).click()
  await expect(row('Fatima')).toContainText('Called · Lead')
  await page.getByRole('link', { name: 'Spam' }).click()
  await expect(row('Spammer')).toBeVisible()

  await page.goto('/today')
  await expect(page.getByText(/Call-backs · \d+ open/).first()).toBeVisible()

  await page.goto('/callbacks')
  const axe = await new AxeBuilder({ page }).analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )
})

test('@b234 call, log "spoke" with a note, it becomes a lead; the After-the-call card', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  const owner = await db.user.findUniqueOrThrow({
    where: { email: DEMO_EMAILS.owner },
    select: { id: true },
  })
  await page.goto(`/callbacks?tab=open&item=${w.soon}`)
  const panel = page.getByRole('region', { name: 'Call-back', exact: true })
  await expect(panel).toContainText(`Hamad Test ${tag}`)
  await expect(page.getByRole('region', { name: 'Reminder' })).toContainText(
    `Call-back for Hamad Test ${tag} due in 15 min`
  )

  const form = panel.getByRole('form', { name: 'After the call' })
  await form.getByRole('radio', { name: 'Spoke' }).check()
  await form
    .getByRole('textbox', { name: 'Call note' })
    .fill('Hose assemblies for a dredger refit. Wants a price list; promised the catalogue today.')
  await form.getByRole('radio', { name: 'Lead' }).check()
  await form.getByRole('button', { name: 'Log call' }).click()
  await expect(page.getByText(/Call logged · became L-\d+/)).toBeVisible()

  const cb = await db.callbackRequest.findUniqueOrThrow({
    where: { id: w.soon },
    select: { status: true, outcome: true, leadId: true, calledById: true },
  })
  expect(cb).toMatchObject({ status: 'converted_lead', outcome: 'spoke', calledById: owner.id })
  expect(cb.leadId).toBeTruthy()

  // The local Inngest stub drops the request: run the Assistant's step as the runner would.
  const req = join(dir, `${tag}-followup.json`)
  writeFileSync(
    req,
    JSON.stringify({
      actionKey: 'log_call_follow_up',
      subjectType: 'callback_request',
      subjectId: w.soon,
      trigger: 'callback.outcome',
      origin: 'live',
      sourceVersion: `${w.soon}:e2e`,
    })
  )
  runStep('action', req)
  await page.goto(`/callbacks?tab=lead&item=${w.soon}`)
  const card = page
    .locator('[data-part="proposal-card"], article')
    .filter({ hasText: 'After the call' })
    .first()
  await expect(card).toContainText('follow up with')
  await expect(card).toContainText('Hose assemblies for a dredger refit')
  await expect(card.getByRole('button', { name: /^Approve/ })).toBeVisible()
})
