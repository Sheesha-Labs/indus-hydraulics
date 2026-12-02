import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'
import type { QuotationWorldOut } from '../support/quotation-world'
import { runStep } from '../support/steps'

/**
 * S17 · Pricing and the client quotation on the quotation world (tests/support/quotation-world.ts): the S16 compare
 * world with picks, the client's enquiry in sales@, a neutral confirmed bank block. The local Inngest stub runs no
 * function, so the #19 and #20 cards are made by the `action` step, as a real run would make them.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const tag = `s17e${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'e2e-s17')
let w: QuotationWorldOut

function card(request: Record<string, unknown>): { actionId: string; ref: string; state: string } {
  const file = join(dir, `${tag}-${Date.now()}.json`)
  writeFileSync(file, JSON.stringify(request))
  return runStep('action', file) as unknown as { actionId: string; ref: string; state: string }
}

async function quotation() {
  return db.quotation.findFirstOrThrow({
    where: { enquiryId: w.enquiryId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      version: true,
      status: true,
      number: true,
      approvedWithWarnings: true,
      priceGuard: true,
    },
  })
}

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(
    file,
    JSON.stringify({ tag, ref: `ENQ-2096-${String(Date.now()).slice(-6)}`, noStamp: true })
  )
  w = runStep('quotation-world', file) as unknown as QuotationWorldOut
})

test.afterAll(async () => {
  runStep('quotation-sequence', 'off')
  await db.mailbox.updateMany({
    where: { address: `sales-${tag}@example.test`, role: 'client' },
    data: { role: 'personal' },
  })
})

test('@b154 pricing: build, slider, a line’s margin, one below-floor card approved with a reason', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.ref}/pricing`)
  const main = page.locator('#content')
  await main.getByRole('button', { name: 'Price these lines' }).click()
  const table = main.getByRole('table', { name: 'Pricing by line' })
  await expect(table).toBeVisible({ timeout: 90_000 })
  await expect(main.getByText('Totals · AED')).toBeVisible()
  await expect(main.getByText(/up to AED 5; AED 10 above 5,000/)).toBeVisible()
  // The stamp choice for this local world (no stamp image on file).
  const q0 = await quotation()
  await db.quotation.update({ where: { id: q0.id }, data: { stampMode: 'no_stamp' } })

  // A line's own margin.
  const first = main.getByRole('textbox', { name: /^Margin on line \d+, percent$/ }).first()
  await first.fill('20')
  await first.press('Enter')
  await expect(first).toHaveValue('20', { timeout: 30_000 })

  // The slider to 8%: lines below the 12% floor.
  const slider = main.getByRole('slider', { name: 'Global margin' })
  await slider.focus()
  for (let i = 0; i < 20; i++) await slider.press('ArrowLeft')
  await expect(main.getByText('Below floor').first()).toBeVisible({ timeout: 30_000 })

  // #19 for the whole quotation: ONE card, the reason recorded once.
  const q = await quotation()
  const c = card({
    actionKey: 'price_quotation',
    subjectType: 'quotation',
    subjectId: q.id,
    enquiryId: w.enquiryId,
    trigger: 'pricing.below_floor',
    origin: 'live',
    sourceVersion: `price:v${q.version}`,
  })
  expect(c.state).toBe('proposed')
  await page.reload()
  const proposal = main
    .locator('article[data-part="proposal"]')
    .filter({ hasText: /below the 12% floor|at .*% \(floor 12%\)/ })
    .first()
  await expect(proposal).toBeVisible({ timeout: 60_000 })
  await proposal.getByText('Strategic client or a first order', { exact: true }).click()
  await proposal.getByRole('button', { name: 'Approve' }).click()
  await expect(
    main.getByText(/Floor exception · Strategic client or a first order/).first()
  ).toBeVisible({
    timeout: 30_000,
  })
  const a11y = await new AxeBuilder({ page }).include('#content').analyze()
  expect(a11y.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual(
    []
  )
})

test('@b155 price guard: approve with warnings, logged on the quotation', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  const q = await quotation()
  const guard = q.priceGuard as { hash: string; warnings: number } | null
  test.skip(!guard?.warnings, 'the world produced no guard warning')
  const c = card({
    actionKey: 'price_quotation',
    subjectType: 'quotation',
    subjectId: q.id,
    enquiryId: w.enquiryId,
    trigger: 'pricing.guard',
    origin: 'live',
    sourceVersion: `guard:${guard!.hash}`,
  })
  await page.goto(`/review?card=${c.ref}`)
  const main = page.locator('#content')
  await expect(main.getByText(/^Price guard · /).first()).toBeVisible({ timeout: 60_000 })
  // With a second option ("Lower line n …") the choice shows; alone, Approve is "Approve with warnings".
  const choice = main.getByText('Approve with warnings', { exact: true })
  if (await choice.count()) await choice.first().click()
  await main.getByRole('button', { name: 'Approve' }).first().click()
  await expect
    .poll(async () => (await quotation()).approvedWithWarnings, { timeout: 30_000 })
    .toBe(true)
})

test('@b156 quotation: VAT treatment, a line not quoted with its reason, the A4 redraws', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.ref}/quotation`)
  const main = page.locator('#content')
  await expect(main.getByText('QUOTATION').first()).toBeVisible({ timeout: 90_000 })
  await main.getByText('Export: zero-rated', { exact: true }).click()
  await expect(main.getByText(/zero-rated/i).first()).toBeVisible({ timeout: 30_000 })
  await main.getByRole('button', { name: 'Mark not quoted' }).first().click()
  await main
    .getByRole('textbox', { name: /^Reason line \d+ is not quoted$/ })
    .fill('obsolete, no current source')
  await main.getByRole('button', { name: 'Save reason' }).click()
  await expect(main.getByText(/Not quoted · obsolete, no current source/).first()).toBeVisible({
    timeout: 30_000,
  })
  const a11y = await new AxeBuilder({ page }).include('#content').analyze()
  expect(a11y.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual(
    []
  )
})

test('@s17-helper-mask a Helper without margins sees sell prices only', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('helper')
  await page.goto(`/enquiries/${w.ref}/pricing`)
  const main = page.locator('#content')
  await expect(main.getByRole('table', { name: 'Prices by line' })).toBeVisible({ timeout: 90_000 })
  const text = await main.innerText()
  expect(text).not.toMatch(/Margin|Markup|Gross profit|Landed|Cash need|%/)
})

test('@s17-unseeded the send card says so and Approve is refused with the explicit sentence', async ({
  page,
  signedInAs,
}) => {
  runStep('quotation-sequence', 'off')
  await signedInAs('owner')
  const q = await quotation()
  const c = card({
    actionKey: 'send_quotation',
    subjectType: 'quotation',
    subjectId: q.id,
    enquiryId: w.enquiryId,
    trigger: 'quotation.send',
    origin: 'live',
    sourceVersion: `send:v${q.version}:unseeded`,
  })
  expect(c.state).toBe('proposed')
  await page.goto(`/review/quotation/${w.ref}`)
  const main = page.locator('#content')
  await expect(main.getByText('Not numbered yet.')).toBeVisible({ timeout: 60_000 })
  await expect(main.getByText(/^Send INDUS\/Q · next free to /)).toBeVisible()
  await main.getByRole('button', { name: 'Approve' }).click()
  await expect(main.getByText(/Quotation numbers start at the cutover/).first()).toBeVisible({
    timeout: 30_000,
  })
  expect((await quotation()).status).toBe('draft')
})

test('@b157 send: approve allocates INDUS/Q, Undo releases it, approving again takes the same number', async ({
  page,
  signedInAs,
}) => {
  runStep('quotation-sequence', 'on')
  await signedInAs('owner')
  const q = await quotation()
  card({
    actionKey: 'send_quotation',
    subjectType: 'quotation',
    subjectId: q.id,
    enquiryId: w.enquiryId,
    trigger: 'quotation.send',
    origin: 'live',
    sourceVersion: `send:v${q.version}:seeded`,
  })
  await page.goto(`/review/quotation/${w.ref}`)
  const main = page.locator('#content')
  await expect(main.getByText('Cover email · in the client’s thread')).toBeVisible({
    timeout: 60_000,
  })
  await expect(main.getByText('Internal · never sent')).toBeVisible()
  await main.getByRole('button', { name: 'Approve' }).click()
  await expect
    .poll(async () => (await quotation()).number, { timeout: 30_000 })
    .toMatch(/^INDUS\/Q\d+$/)
  const number = (await quotation()).number
  await main.getByRole('button', { name: 'Undo' }).first().click()
  await expect.poll(async () => (await quotation()).status, { timeout: 30_000 }).toBe('draft')
  await page.reload()
  await main.getByRole('button', { name: 'Approve' }).click()
  await expect.poll(async () => (await quotation()).number, { timeout: 30_000 }).toBe(number)
})
