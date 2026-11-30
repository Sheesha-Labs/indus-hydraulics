import type { Page } from '@playwright/test'
import { opsDb as db } from '@indus/ops-db'
import { seedCoverage, type ResearchSeed } from '../../src/server/sourcing/testing/research-seed'
import { expect, test } from '../signed-in'
import { prepare, settle } from '../visual/helpers'
import { compareToBoardPng, recordParity, type Mask } from './compare'
import { hasReference } from './reference'

/**
 * S13 · supplier discovery boards (local design parity at 1440 × 940). Data is the neutral S13 seed (the S12
 * rig-spares enquiry on trades of its own), so names, counts and dates differ from the board's; the sidebar is
 * masked.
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

const tag = `s13p${Date.now().toString(36)}`
let seed: ResearchSeed

test.beforeAll(async () => {
  seed = await seedCoverage(db, { tag, ref: `ENQ-2092-${String(Date.now()).slice(-6)}` })
})

const FRAMES = [
  {
    board: '122',
    path: () => `/enquiries/${seed.ref}/suppliers?gap=all`,
    limit: 0.12,
    note: 'Neutral seed (client, title, refs and supplier names differ); each group card has a checkbox to choose what the run covers; the group and panel Find suppliers buttons are secondary because the header Find suppliers is the one primary (one-primary rule); the strip keeps the overview sentence; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
] as const

for (const f of FRAMES) {
  test(`board-${f.board} · P13 discovery parity`, async ({ page, signedInAs }) => {
    test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
    await signedInAs('owner')
    await prepare(page)
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.goto(f.path())
    await settle(page)
    await page.waitForLoadState('networkidle')
    const masks = await boxesOf(page, f.masks)
    const { ratio, size } = await compareToBoardPng(page, `${f.board}.png`, {
      name: `p13-${f.board}`,
      masks,
    })
    recordParity({
      board: f.board,
      group: 'P13 supplier discovery',
      ratio,
      area: `full frame ${size}, ${masks.length} masks`,
      limit: f.limit,
      note: f.note,
    })
    console.log(`board-${f.board}: ${ratio.toFixed(4)}`)
    expect(ratio).toBeLessThanOrEqual(f.limit)
  })
}
