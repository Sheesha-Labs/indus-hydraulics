import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import { seedCoverage, type ResearchSeed } from '../../src/server/sourcing/testing/research-seed'
import { expect, test } from '../signed-in'

/**
 * S13 · supplier discovery. Board 122: the Suppliers tab in gap mode orders groups uncovered → thin → covered with
 * their known suppliers, the header leads to Find suppliers, the panel shows the estimate and the cap, and Find
 * suppliers on a group starts a run and opens it. The all-covered state says so.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const tag = `s13e${Date.now().toString(36)}`
let seed: ResearchSeed

test.beforeAll(async () => {
  seed = await seedCoverage(db, { tag, ref: `ENQ-2094-${String(Date.now()).slice(-6)}` })
})

test('board 122 · coverage gaps lead to discovery and Find suppliers starts a run', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${seed.ref}/suppliers`)
  await expect(page.getByRole('link', { name: 'Find suppliers' }).first()).toHaveAttribute(
    'href',
    `/enquiries/${seed.ref}/suppliers?gap=all`
  )
  await page.goto(`/enquiries/${seed.ref}/suppliers?gap=all`)
  const built = page.locator('[data-built="enquiry-coverage"]')
  await expect(built).toBeVisible()
  const order = await built
    .locator('section[data-coverage]')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.coverage))
  // Two columns, cards dealt in coverage order: uncovered, uncovered, thin, thin, covered.
  expect([...order].sort()).toEqual(['covered', 'thin', 'thin', 'uncovered', 'uncovered'])
  await expect(built.getByText('No known supplier', { exact: true })).toHaveCount(2)
  await expect(built.getByText('Only 1 supplier · ask more?')).toHaveCount(2)
  await expect(built.getByText('Covered · 2')).toBeVisible()
  await expect(built.getByText(`Sample Electricals LLC ${tag}, Deira · Stockist`)).toBeVisible()

  const panel = page.getByRole('region', {
    name: /Find suppliers for 2 uncovered groups and widen 2 thin ones/,
  })
  await expect(panel.getByText('4 of 5')).toBeVisible()
  await expect(panel.getByRole('definition').last()).toContainText('USD 5.00')
  await expect(panel).toContainText('Cap per enquiry')
  await expect(panel.getByText(/The client’s name is never part of a search/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Change in Autopilot ↗' })).toHaveAttribute(
    'href',
    '/assistant/autopilot?action=research_suppliers'
  )

  const axe = await new AxeBuilder({ page }).include('[data-built="enquiry-coverage"]').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])

  const esp = built
    .locator('section[data-coverage="uncovered"]')
    .filter({ hasText: 'ESP penetrators' })
  await esp.getByRole('button', { name: 'Find suppliers' }).click()
  await page.waitForURL(/\/suppliers\/research\/[0-9a-f-]{36}$/)
  const runId = page.url().split('/').pop()!
  const run = await db.researchRun.findUniqueOrThrow({
    where: { id: runId },
    select: { status: true, groupIds: true, _count: { select: { sweeps: true } } },
  })
  expect(run).toMatchObject({ status: 'queued', _count: { sweeps: 5 } })
  expect(run.groupIds).toHaveLength(1)
  await db.researchRun.update({ where: { id: runId }, data: { status: 'stopped' } })
})

test('board 122 · every group covered: the empty state, Find suppliers still there', async ({
  page,
  signedInAs,
}) => {
  const s = await seedCoverage(db, {
    tag: `${tag}c`,
    ref: `ENQ-2094-${String(Date.now() + 3).slice(-6)}`,
  })
  // Two more known suppliers on each remaining trade.
  for (const [i, trade] of s.tradeIds.entries())
    for (const n of [1, 2]) {
      if (i === 0) continue
      await db.company.create({
        data: {
          name: `Sample Extra ${i}-${n} ${tag}c`,
          isSupplier: true,
          country: 'AE',
          supplierProfile: { create: { type: 'stockist', tier: 'approved' } },
          contacts: {
            create: {
              name: 'Desk',
              email: `desk${i}${n}@extra-${tag}c.example`,
              sourceKind: 'verified_on_page',
              verifiedAt: new Date(),
            },
          },
          lineCards: { create: { tradeId: trade, verifiedAt: new Date() } },
        },
      })
    }
  await signedInAs('owner')
  await page.goto(`/enquiries/${s.ref}/suppliers?gap=all`)
  await expect(page.getByText('Every group has 2 or more known suppliers.')).toBeVisible()
  await expect(page.getByText('Find suppliers stays available for a wider field.')).toBeVisible()
})
