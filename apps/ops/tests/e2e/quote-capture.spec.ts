import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import { releaseSeedMailboxes } from '../../src/server/sourcing/testing/chasing-seed'
import { expect, test } from '../signed-in'
import { runStep } from '../support/steps'
import type { QuoteWorld } from '../support/quote-world'

/**
 * S15 · boards 142 and 146 on the quote world (tests/support/quote-world.ts). The Compare tab lists the captured
 * quotes; a quote opens the capture view with the original on the left; clicking a captured value marks where it
 * was read; there is no input for a price; Confirm is a person's; the validity page shows each FX lock and the
 * coverage against the decision date.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(150_000)

const tag = `s15e${Date.now().toString(36)}`
let w: QuoteWorld

test.beforeAll(async () => {
  const dir = join(process.cwd(), 'test-results', 'e2e-s15')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}.json`)
  writeFileSync(file, JSON.stringify({ tag, ref: `ENQ-2093-${String(Date.now()).slice(-6)}` }))
  w = runStep('quote-world', file) as unknown as QuoteWorld
})

test.afterAll(async () => {
  await releaseSeedMailboxes(db)
})

test('board 142: from the Compare tab to the captured quote, values traced to the source', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.enquiryRef}/compare`)
  const main = page.locator('#content')
  await expect(main.getByRole('table', { name: 'Captured supplier quotes' })).toBeVisible()
  await main.getByRole('link', { name: /EBC-Q-/ }).click()
  await expect(page).toHaveURL(new RegExp(`/compare/quotes/${w.pdfQuoteId}$`))
  await expect(main.getByRole('heading', { name: /^Quote EBC-Q-/, level: 1 })).toBeVisible()
  await expect(main.getByRole('region', { name: 'Source' })).toContainText('Source · ebc-q-')
  await expect(main.getByRole('region', { name: 'Quote' })).toContainText('Currency · Incoterm')
  await expect(main.getByRole('region', { name: 'Quote' })).toContainText('AED · none needed')
  // Every captured value is a button that marks its span; nothing on the page takes a typed price.
  const price = main
    .getByRole('region', { name: 'Captured lines' })
    .getByRole('button', { name: /AED 412\.00/ })
  await price.click()
  await expect(price).toHaveAttribute('aria-pressed', 'true')
  await expect(main.locator('input[name*="price" i], input[name*="qty" i]')).toHaveCount(0)
  const axe = await new AxeBuilder({ page }).include('#content').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])
  await main.getByRole('button', { name: 'Confirm' }).click()
  await expect(main.getByText(/Confirmed · (KB|[A-Z]{1,3})/).first()).toBeVisible()
  expect((await db.supplierQuote.findUniqueOrThrow({ where: { id: w.pdfQuoteId } })).status).toBe(
    'confirmed'
  )
})

test('board 142: a quote with exceptions cannot be confirmed yet', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.enquiryRef}/compare/quotes/${w.exceptionsQuoteId}`)
  const main = page.locator('#content')
  await expect(main.getByRole('button', { name: 'Confirm' })).toBeDisabled()
  await expect(main.getByText(/exceptions? open: resolve them in Review first/)).toBeVisible()
})

test('board 146: validity and FX against the decision date', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.enquiryRef}/compare/validity`)
  const main = page.locator('#content')
  await expect(main.getByRole('heading', { name: 'Validity and FX', level: 1 })).toBeVisible()
  const table = main.getByRole('table', { name: 'Captured quotes' })
  await expect(table).toContainText('3.6725')
  await expect(table).toContainText('0.02412')
  await expect(table).toContainText('Covers')
  await expect(main.getByText(/Source: Central Bank of the UAE daily rate/)).toBeVisible()
})

test('board 143: each exception has its options; Apply decides it; the last one confirms the quote', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/review/quotes/${w.enquiryRef}`)
  const main = page.locator('#content')
  await expect(
    main.getByRole('heading', { name: /^Quote mapping · \d+ exceptions?$/, level: 1 })
  ).toBeVisible()
  await expect(main.getByRole('complementary', { name: 'Rule' })).toContainText('never retyped')
  const basis = main.locator('[data-exception="price_basis_conversion"]')
  await expect(basis).toContainText('Supplier wrote')
  await expect(basis.getByRole('radio', { name: /EUR 692\.50 per piece/ })).toBeChecked()
  const moq = main.locator('[data-exception="moq"]')
  await expect(moq).toContainText('Keep')
  const axe = await new AxeBuilder({ page }).include('#content').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])
  await moq.getByRole('button', { name: 'Apply' }).click()
  await expect(main.locator('[data-exception="moq"]')).toHaveCount(0)
  for (const kind of ['price_basis_conversion', 'unmatched_line']) {
    const card = main.locator(`[data-exception="${kind}"]`)
    if (await card.count()) {
      await card.getByRole('button', { name: 'Apply' }).click()
      await expect(card).toHaveCount(0)
    }
  }
  await expect
    .poll(
      async () =>
        (await db.supplierQuote.findUniqueOrThrow({ where: { id: w.exceptionsQuoteId } })).status
    )
    .toBe('confirmed')
  const line = await db.supplierQuoteLine.findFirstOrThrow({
    where: { quoteId: w.exceptionsQuoteId, printedUnitPrice: '1.385,00' },
  })
  expect(line.unitPrice?.toString()).toBe('692.5')
})

test('board 144: partial, regret, alternative and conditional from the captured lines', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.enquiryRef}/compare?panel=states`)
  await expect(page).toHaveURL(new RegExp(`/compare/states$`))
  const main = page.locator('#content')
  await expect(main.getByRole('heading', { name: 'Quote states', level: 1 })).toBeVisible()
  for (const k of ['partial', 'regret', 'alternative', 'conditional'])
    await expect(main.locator(`[data-state-card="${k}"]`).first()).toBeVisible()
  await expect(main.locator('[data-state-card="partial"]').first()).toContainText(
    'chasers count from the promised date'
  )
  await expect(main.locator('[data-state-card="regret"]').first()).toContainText(
    'Counted as a reply and a regret'
  )
  await expect(main.locator('[data-state-card="alternative"]').first()).toContainText(
    'client approval needed'
  )
  const axe = await new AxeBuilder({ page }).include('#content').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])
})

test('board 145: v2 against v1, the effect, and the Owner’s decision', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${w.enquiryRef}/compare/quotes/${w.v2QuoteId}?v=2`)
  const main = page.locator('#content')
  await expect(main.getByText('v1 Superseded')).toBeVisible()
  await expect(main.getByText('v2 Current')).toBeVisible()
  await expect(main.getByRole('heading', { name: 'Changes v1 → v2' })).toBeVisible()
  await expect(main.getByRole('table')).toContainText('−')
  await expect(main.getByText('FX relocked at v2 capture')).toBeVisible()
  await expect(main.getByRole('button', { name: 'Rebuild quotation lines' })).toBeVisible()
})

test('board 147: the capture states sheet', async ({ page }) => {
  await page.goto('/_kit/quote-states')
  for (const t of [
    'Password-protected PDF',
    'Poor image',
    'Quote over 3 emails',
    'Portal link instead of a file',
    'Currency not stated',
    'Forwarded twice',
    'Manual path',
    'Capturing',
  ])
    await expect(page.getByRole('region', { name: t })).toBeVisible()
})
