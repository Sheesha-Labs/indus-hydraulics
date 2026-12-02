import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from '../signed-in'
import type { CompareWorldOut as CompareWorld } from '../support/compare-world'
import { runStep } from '../support/steps'
import { prepare, settle } from '../visual/helpers'
import { compareToBoardPng, recordParity, type Mask } from './compare'
import { hasReference } from './reference'

/**
 * S16 · Compare and recommend (local design parity at 1440 × 940) on the compare world: the S12 bearings group
 * sent to four suppliers in three currencies with neutral names, the Assistant's pick accepted and one override;
 * four lines quoted where the board draws six of twelve, so figures, names and dates differ; sidebar masked.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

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

const tag = `s16p${Date.now().toString(36)}`
let w: CompareWorld

test.beforeAll(async () => {
  const dir = join(process.cwd(), 'test-results', 'p16')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(
    file,
    JSON.stringify({ tag, ref: `ENQ-2095-${String(Date.now()).slice(-6)}`, picks: true })
  )
  w = runStep('compare-world', file) as unknown as CompareWorld
})

const FRAMES = [
  {
    board: '148',
    path: () => `/enquiries/${w.ref}/compare`,
    limit: 0.16,
    note: 'Neutral compare world: four suppliers (two EUR, GBP, USD), four quoted lines of eleven, Assistant’s pick accepted and one override on #3; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '149',
    path: () => `/enquiries/${w.ref}/compare?landed=${w.cell['1:1']}`,
    limit: 0.16,
    note: 'Neutral compare world: no rate card, HS code or TT history on file, so freight, insurance, duty and bank are the labelled defaults (the board draws data for each); the drawer docks beside the grid; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '151',
    path: () => `/enquiries/${w.ref}/compare?view=coverage`,
    limit: 0.16,
    note: 'Neutral compare world: every quoted line has two quotes and nothing is past reply-by or above a last won price, so only the coverage card shows (the board draws four cards); sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '150',
    path: () => `/enquiries/${w.ref}/deviations`,
    limit: 0.16,
    note: 'Neutral compare world: the one alternative make in the world, accepted; no client RFQ clause stored yet, so the clause card is not drawn; Review draft secondary (one primary per view); sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '152',
    path: () => `/enquiries/${w.ref}/compare`,
    limit: 0.2,
    note: 'Neutral compare world with one supplier lesson: the chip in the cells and the lesson card under the grid; the board draws one line with two lessons and the explainer and Why? cards beside it; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '169',
    path: () => `/enquiries/${w.ref}/lines`,
    limit: 0.2,
    note: 'Neutral compare world: eleven lines, the no-source line regretted by two suppliers with research done; the board draws fourteen hose lines; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
] as const

for (const f of FRAMES) {
  test(`board-${f.board} · P12 compare parity @b${f.board}`, async ({ page, signedInAs }) => {
    test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
    await signedInAs('owner')
    await prepare(page)
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.goto(f.path())
    await settle(page)
    await page.waitForLoadState('networkidle')
    const masks = await boxesOf(page, f.masks)
    const { ratio, size } = await compareToBoardPng(page, `${f.board}.png`, {
      name: `p16-${f.board}`,
      masks,
    })
    recordParity({
      board: f.board,
      group: 'P12 compare and recommend',
      ratio,
      area: `full frame ${size}, ${masks.length} masks`,
      limit: f.limit,
      note: f.note,
    })
    console.log(`board-${f.board}: ${ratio.toFixed(4)}`)
    expect(ratio).toBeLessThanOrEqual(f.limit)
  })
}
