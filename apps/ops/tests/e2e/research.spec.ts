import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import {
  seedCoverage,
  seedRun,
  type ResearchSeed,
} from '../../src/server/sourcing/testing/research-seed'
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

test('board 123 · the run shows the brief, regions, cost and candidates; Stop asks the run to stop', async ({
  page,
  signedInAs,
}) => {
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const s = await seedCoverage(db, {
    tag: `${tag}r`,
    ref: `ENQ-2094-${String(Date.now() + 5).slice(-6)}`,
  })
  const r = await seedRun(db, s, { tag: `${tag}r`, startedById: owner.id })
  await signedInAs('owner')
  await page.goto(`/enquiries/${s.ref}/suppliers/research/${r.runId}`)
  const built = page.locator('[data-built="research-run"]')
  await expect(built.getByRole('heading', { name: 'Finding suppliers · 4 groups' })).toBeVisible()
  await expect(built.getByText('Brief · Group 3')).toBeVisible()
  const regions = built.getByRole('list', { name: 'Regions in order' })
  await expect(regions.getByRole('listitem')).toHaveText([
    'UAE ✓',
    'GCC ✓',
    'India · now',
    'OEM / authorised',
    'China',
  ])
  await expect(
    built.getByText('Search text: the part spec only. No client name, reference or site.')
  ).toBeVisible()
  await expect(built.getByLabel('Last search')).toContainText(
    'WHP-5K-4AWG 5 kV #4 AWG penetrator manufacturer India'
  )
  await expect(built.getByText('USD 1.84 of 5.00')).toBeVisible()
  await expect(built.getByText('Candidates · 13 so far')).toBeVisible()
  await expect(built.getByText('Verified · page').first()).toBeVisible()
  await expect(built.getByText('Already known · merged')).toBeVisible()
  await expect(built.getByText('Not suitable · no penetrators')).toBeVisible()
  await expect(page.locator('[data-variant="primary"]:visible')).toHaveCount(0)
  const axe = await new AxeBuilder({ page }).include('[data-built="research-run"]').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])

  await built.getByRole('button', { name: 'Stop' }).click()
  await expect(page.getByText('Stopping before the next search')).toBeVisible()
  await expect
    .poll(
      async () =>
        (
          await db.researchRun.findUniqueOrThrow({
            where: { id: r.runId },
            select: { stopRequestedAt: true },
          })
        ).stopRequestedAt
    )
    .not.toBeNull()
})

test('board 127 · stopped by you, with Resume from India; the cap reached asks the Owner', async ({
  page,
  signedInAs,
}) => {
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const s = await seedCoverage(db, {
    tag: `${tag}s`,
    ref: `ENQ-2094-${String(Date.now() + 9).slice(-6)}`,
  })
  const stopped = await seedRun(db, s, { tag: `${tag}s`, startedById: owner.id, status: 'stopped' })
  await signedInAs('owner')
  await page.goto(`/enquiries/${s.ref}/suppliers/research/${stopped.runId}`)
  const state = page.getByRole('region', { name: 'Stopped by you' })
  await expect(state).toContainText(/Stopped at \d\d:\d\d · USD 1\.84 spent · 13 candidates kept\./)
  await state.getByRole('button', { name: 'Resume from India' }).click()
  await expect
    .poll(
      async () =>
        (
          await db.researchRun.findUniqueOrThrow({
            where: { id: stopped.runId },
            select: { status: true },
          })
        ).status
    )
    .toBe('queued')

  const s2 = await seedCoverage(db, {
    tag: `${tag}b`,
    ref: `ENQ-2094-${String(Date.now() + 11).slice(-6)}`,
  })
  const capped = await seedRun(db, s2, {
    tag: `${tag}b`,
    startedById: owner.id,
    status: 'budget_reached',
  })
  await page.goto(`/enquiries/${s2.ref}/suppliers/research/${capped.runId}`)
  const cap = page.getByRole('region', { name: 'Research budget reached' })
  await expect(cap).toContainText(`Cap of USD 5.00 reached on ${s2.ref}.`)
  await expect(cap.getByText('Allow USD 3 more for this enquiry')).toBeVisible()
  await cap.getByRole('button', { name: 'Continue' }).click()
  await expect
    .poll(async () =>
      (
        await db.researchRun.findUniqueOrThrow({
          where: { id: capped.runId },
          select: { extraAllowanceUsd: true },
        })
      ).extraAllowanceUsd.toFixed(2)
    )
    .toBe('3.00')
})

test('board 124 · candidates with verified contacts and flags; two clicks put one on the RFQ', async ({
  page,
  signedInAs,
}) => {
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const s = await seedCoverage(db, {
    tag: `${tag}k`,
    ref: `ENQ-2094-${String(Date.now() + 13).slice(-6)}`,
  })
  const r = await seedRun(db, s, { tag: `${tag}k`, startedById: owner.id })
  await signedInAs('owner')
  await page.goto(`/enquiries/${s.ref}/suppliers/research/${r.runId}?group=${r.espGroupId}`)
  const built = page.locator('[data-built="research-candidates"]')
  await expect(built.getByRole('heading', { name: 'Candidates · ESP penetrators' })).toBeVisible()
  await expect(
    built.getByText(/candidates · A \d · B \d · C \d · research cost USD 1\.01/)
  ).toBeVisible()
  const maker = built.getByRole('article', { name: `Example Penetrator Systems Pvt Ltd ${tag}k` })
  await expect(maker.getByText('Manufacturer', { exact: true })).toBeVisible()
  await expect(maker.getByText('✓ verified on page').first()).toBeVisible()
  await expect(maker.getByRole('link', { name: 'Export page ↗' })).toBeVisible()
  const trader = built.getByRole('article', { name: `Example Oilfield Trading LLC ${tag}k` })
  await expect(trader.getByText('directory only')).toBeVisible()
  await expect(trader.getByText('Claims OEM authorisation, not on the OEM’s locator')).toBeVisible()
  const cheap = built.getByRole('article', { name: `Sample Petroleum Machinery ${tag}k` })
  await expect(cheap.getByText('Manufacturer (unbranded)')).toBeVisible()
  await expect(cheap.getByRole('listitem')).toHaveCount(2)
  await expect(built.getByText(/Already known · supplier since \d{4}/)).toBeVisible()
  await expect(page.locator('[data-variant="primary"]:visible')).toHaveCount(1)
  const axe = await new AxeBuilder({ page }).include('[data-built="research-candidates"]').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])

  // Verified contacts only hides the directory-only candidate.
  await built.getByRole('button', { name: 'Verified contacts only' }).click()
  await expect(page).toHaveURL(/verified=1/)
  await expect(built.getByRole('article', { name: `Sample Tong & Tools WLL ${tag}k` })).toHaveCount(
    0
  )
  await built.getByRole('button', { name: 'Verified contacts only' }).click()

  await maker.getByRole('button', { name: 'Add to this RFQ' }).click()
  await expect(maker.getByText(/✓ On IH-RFQ-/)).toBeVisible()
  const draft = page.getByRole('link', { name: /Draft RFQ IH-RFQ-.* · 1/ })
  await expect(draft).toBeVisible()
  await draft.click()
  await page.waitForURL(/\/rfqs\/IH-RFQ-/)
  const rec = await db.supplierRfqRecipient.findFirstOrThrow({
    where: { supplier: { name: `Example Penetrator Systems Pvt Ltd ${tag}k` } },
    select: { firstContact: true, status: true },
  })
  expect(rec).toEqual({ firstContact: true, status: 'draft' })
})
