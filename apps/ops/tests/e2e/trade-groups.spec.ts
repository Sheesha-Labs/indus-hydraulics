import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import { seedGroups, seedSourcing } from '../../src/server/sourcing/testing/sourcing-seed'
import { expect, test } from '../signed-in'

/**
 * S12-T02 · board 134: the Suppliers tab shows one card per trade group with its ref; a line moves by its keyboard
 * "Move to…" menu; two lines split into a new group with a new ref; merging gives the larger group's ref to the
 * result and releases the other (nothing was sent). axe clean.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const tag = `s12tg${Date.now().toString(36)}`
let enquiryRef = ''
let groups: Awaited<ReturnType<typeof seedGroups>> = []

test.beforeAll(async () => {
  const seed = await seedSourcing(db, {
    tag,
    ref: `ENQ-2094-${String(Date.now()).slice(-6)}`,
    suppliers: false,
  })
  enquiryRef = seed.ref
  groups = await seedGroups(db, seed)
})

const card = (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('region', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}( ·|$)`) })

test('board-134 · groups with refs; move by keyboard; split; merge keeps the larger ref', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${enquiryRef}/suppliers`)
  await expect(page.locator('[data-built="enquiry-suppliers"]')).toBeVisible()
  for (const g of groups) await expect(page.getByRole('link', { name: g.ref })).toBeVisible()

  // Move line 11 (a bearing housing) to Limit switches with the keyboard menu, then back.
  await page.getByRole('button', { name: 'Move line 11 to another group' }).click()
  await page.getByRole('menuitem', { name: 'Limit switches' }).click()
  await expect(card(page, 'Limit switches').getByText('SNL 520 housing')).toBeVisible()
  await card(page, 'Limit switches')
    .getByRole('button', { name: 'Move line 11 to another group' })
    .click()
  await page.getByRole('menuitem', { name: 'Bearings', exact: true }).click()
  await expect(card(page, 'Bearings').getByText('SNL 520 housing')).toBeVisible()

  // Split lines 1 and 2 out of Bearings: a new group with a new ref.
  await page.getByRole('checkbox', { name: 'Select line 1', exact: true }).check()
  await page.getByRole('checkbox', { name: 'Select line 2', exact: true }).check()
  await page.getByRole('button', { name: 'Split' }).click()
  const split = card(page, 'Bearings (split)')
  await expect(split).toBeVisible()
  await expect(split.getByRole('link', { name: /IH-RFQ-/ })).toBeVisible()
  const splitRef = (await split.getByRole('link', { name: /IH-RFQ-/ }).textContent())!.trim()
  const bearingsRef = groups.find((g) => g.name === 'Bearings')!.ref
  expect(splitRef).not.toBe(bearingsRef)

  // Merge them back: Bearings has more lines (2 vs 2: equal, older ref wins), so Bearings' ref stays.
  await page.getByRole('checkbox', { name: 'Select group Bearings (split)' }).check()
  await page.getByRole('checkbox', { name: 'Select group Bearings', exact: true }).check()
  await page.getByRole('button', { name: 'Merge' }).click()
  await expect(card(page, 'Bearings (split)')).toHaveCount(0)
  await expect(card(page, 'Bearings').getByRole('link', { name: bearingsRef })).toBeVisible()
  const released = await db.issuedNumber.findFirstOrThrow({
    where: { sequenceKey: 'supplier_rfq', formatted: splitRef },
    select: { status: true },
  })
  expect(released.status).toBe('released')

  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )
})
