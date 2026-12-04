import type { Page } from '@playwright/test'
import { expect, test } from '../signed-in'
import {
  clearWalkthrough,
  seedWalkthrough,
  type SeededWalkthrough,
} from '../support/walkthrough-world'
import { prepare, settle } from '../visual/helpers'
import { compareToBoardPng, recordParity, type Mask } from './compare'
import { hasReference } from './reference'

/**
 * S35 · first day boards (local design parity at 1440 × 940): 224 the first hour. The sidebar is masked
 * (signed-in names and counts differ from the boards').
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

async function boxesOf(page: Page, selectors: readonly string[]): Promise<Mask[]> {
  const out: Mask[] = []
  for (const s of selectors)
    for (const el of await page.locator(s).all()) {
      const b = await el.boundingBox()
      if (b)
        out.push({
          x: Math.floor(b.x),
          y: Math.floor(b.y),
          w: Math.ceil(b.width),
          h: Math.ceil(b.height),
        })
    }
  return out
}

const FRAMES = [
  {
    board: '224',
    path: '/today',
    limit: 0.2,
    note: 'S35-T01: a seeded walk-through on a local test email (dry-run enquiry, no lines or groups yet, so step 1 of 4 where the board shows step 3); "+ops" forwarding is not offered yet so the Try it now line says "Pick one below"; the picked email carries "In the walk-through" instead of a button; local import job state; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
] as const

let seeded: SeededWalkthrough | null = null
test.beforeAll(async () => {
  seeded = await seedWalkthrough()
})
test.afterAll(async () => {
  await clearWalkthrough(seeded)
})

for (const f of FRAMES) {
  test(`board-${f.board} · P35 first day parity`, async ({ page, signedInAs }) => {
    test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
    await signedInAs('owner')
    await prepare(page)
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.goto(f.path)
    await settle(page)
    await page.waitForLoadState('networkidle')
    const masks = await boxesOf(page, f.masks)
    const { ratio, size } = await compareToBoardPng(page, `${f.board}.png`, {
      name: `p35-${f.board}`,
      masks,
    })
    recordParity({
      board: f.board,
      group: 'P35 first day',
      ratio,
      area: `full frame ${size}, ${masks.length} masks`,
      limit: f.limit,
      note: f.note,
    })
    console.log(`board-${f.board}: ${ratio.toFixed(4)}`)
    expect(ratio).toBeLessThanOrEqual(f.limit)
  })
}

// S35-T02: board 225 is a state sheet; /_kit/empty lays the ten EmptyStates out the same way.
test('board-225 · P35 empty states sheet', async ({ page }) => {
  test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
  await prepare(page)
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.goto('/_kit/empty')
  await settle(page)
  await page.waitForLoadState('networkidle')
  const { ratio, size } = await compareToBoardPng(page, '225.png', { name: 'p35-225' })
  const limit = 0.05
  recordParity({
    board: '225',
    group: 'P35 first day',
    ratio,
    area: `full frame ${size}`,
    limit,
    note: 'S35-T02: the registry fallback copy (pages read the Owner’s copy from help_article); kit 32px boxed buttons',
  })
  console.log(`board-225: ${ratio.toFixed(4)}`)
  expect(ratio).toBeLessThanOrEqual(limit)
})

// S35-T03: board 226 is an overlay sheet; /_kit/tips draws the real TipBubble under sample controls.
test('board-226 · P35 guided tips sheet', async ({ page }) => {
  test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
  await prepare(page)
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.goto('/_kit/tips')
  await settle(page)
  await page.waitForLoadState('networkidle')
  const { ratio, size } = await compareToBoardPng(page, '226.png', { name: 'p35-226' })
  const limit = 0.06
  recordParity({
    board: '226',
    group: 'P35 first day',
    ratio,
    area: `full frame ${size}`,
    limit,
    note: 'S35-T03: fictional group and company names; the registry fallback copy; sample controls drawn with kit parts',
  })
  console.log(`board-226: ${ratio.toFixed(4)}`)
  expect(ratio).toBeLessThanOrEqual(limit)
})

// S35-T04: board 227 and shell S06A, the Help panel docked on Today. The page under it is masked (the boards
// draw other pages), so the panel is what is compared.
async function openHelp(page: Page) {
  for (let i = 0; i < 20; i++) {
    await page.locator('body').press('?')
    if (await page.getByRole('complementary', { name: 'Help' }).isVisible()) return
    await page.waitForTimeout(500)
  }
}

for (const f of [
  {
    board: 'S06A',
    limit: 0.2,
    note: 'S35-T04: the panel on Today (the board shows it on Compare); its On this page lists Today’s how-tos; the Ask box and the shortcut list follow; main and sidebar masked',
    ask: false,
  },
  {
    board: '227',
    limit: 0.2,
    note: 'S35-T04: a how-to question answered from its article (the board shows a data answer); How to with the cancel article open; the message button sits in the footer; main and sidebar masked',
    ask: true,
  },
] as const) {
  test(`board-${f.board} · P35 help panel`, async ({ page, signedInAs }) => {
    test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
    await signedInAs('owner')
    await prepare(page)
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.goto('/today')
    await settle(page)
    await page.waitForLoadState('networkidle')
    await openHelp(page)
    const help = page.getByRole('complementary', { name: 'Help' })
    await expect(help.getByRole('heading', { name: 'On this page' })).toBeVisible()
    if (f.ask) {
      await help
        .getByLabel('Ask the Assistant about the console')
        .fill('How do I cancel a quotation you already sent?')
      await help.getByRole('button', { name: 'Ask', exact: true }).click()
      await expect(help.locator('[data-part="help-answer"]')).toBeVisible()
      await help
        .getByRole('button', { name: /Cancel a quotation you already sent/ })
        .last()
        .click()
    }
    await page.waitForTimeout(400)
    const masks = await boxesOf(page, ['[data-part="sidebar"]', 'main#content'])
    const { ratio, size } = await compareToBoardPng(page, `${f.board}.png`, {
      name: `p35-${f.board}`,
      masks,
    })
    recordParity({
      board: f.board,
      group: 'P35 first day',
      ratio,
      area: `full frame ${size}, ${masks.length} masks`,
      limit: f.limit,
      note: f.note,
    })
    console.log(`board-${f.board}: ${ratio.toFixed(4)}`)
    expect(ratio).toBeLessThanOrEqual(f.limit)
  })
}
