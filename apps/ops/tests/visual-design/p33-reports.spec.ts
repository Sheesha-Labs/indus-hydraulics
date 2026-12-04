import type { Page } from '@playwright/test'
import { expect, test } from '../signed-in'
import { prepare, settle } from '../visual/helpers'
import { compareToBoardPng, recordParity, type Mask } from './compare'
import { hasReference } from './reference'

/**
 * S33 · Reports (local design parity at 1440 × 940) on the shared local database: the figures, names and the
 * number of rows differ from the boards, so the frame is compared with the sidebar masked and the relative
 * "+n since Monday" line masked.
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
    board: '53',
    path: '/reports/overdue',
    limit: 0.2,
    note: 'Local database: different counts, people and rows (the board draws 23 items and six rows); sidebar and the relative "+n since Monday" line masked',
    masks: ['[data-part="sidebar"]', '[data-part="overdue-kpis"] small'],
  },
  {
    board: '54',
    path: '/reports/winloss?period=12m',
    limit: 0.2,
    note: 'Local database: few decided quotations, different categories and clients; the insight notes are masked (model text or the facts fallback)',
    masks: ['[data-part="sidebar"]', '[data-part="note"]'],
  },
  {
    board: '55',
    path: '/reports/pipeline',
    limit: 0.2,
    note: 'Local database: different stage counts, months and categories; the insight note is masked',
    masks: ['[data-part="sidebar"]', '[data-part="note"]'],
  },
] as const

for (const f of FRAMES) {
  test(`board-${f.board} · S33 reports parity @b${f.board}`, async ({ page, signedInAs }) => {
    test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
    await signedInAs('owner')
    await prepare(page)
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.goto(f.path)
    await settle(page)
    await page.waitForLoadState('networkidle')
    const masks = await boxesOf(page, f.masks)
    const { ratio, size } = await compareToBoardPng(page, `${f.board}.png`, {
      name: `p33-${f.board}`,
      masks,
    })
    recordParity({
      board: f.board,
      group: 'S33 reports',
      ratio,
      area: `full frame ${size}, ${masks.length} masks`,
      limit: f.limit,
      note: f.note,
    })
    console.log(`board-${f.board}: ${ratio.toFixed(4)}`)
    expect(ratio).toBeLessThanOrEqual(f.limit)
  })
}
