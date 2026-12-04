import { expect, test } from '../signed-in'
import { prepare, settle } from '../visual/helpers'
import { compareToBoardPng, recordParity } from './compare'
import { hasReference } from './reference'

/**
 * S36 · system state sheets (local design parity at 1440 × 940): boards 220–223 are state sheets; /_kit/states/<n>
 * draws the console's own banners and held badges with fictional names.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

for (const f of [
  {
    board: '220',
    limit: 0.1,
    note: 'S36-T01: fictional names; banner copy is the console’s S04–S07 wording (the board’s drafts differ in places) and the board draws a status glyph in each banner; the limit banner keeps the architecture’s wording (Operations’ own daily limit, not Google’s); Assistant-paused and mailbox-paused copy from the console rules',
  },
  {
    board: '221',
    limit: 0.08,
    note: 'S36-T02: fictional names and domains; the one Unsure card for every instance; options wrap as the text needs',
  },
  {
    board: '222',
    limit: 0.1,
    note: 'S36-T03: fictional names; the link expiry is the C20 setting (60 days), not the board’s 30; banners drawn without the board’s status glyph',
  },
  {
    board: '223',
    limit: 0.1,
    note: 'S36-T04: the desktop OfflineState in the third column (the board’s phone queue is out of scope, §1.5) — masked; fictional names',
  },
] as const) {
  test(`board-${f.board} · P36 states sheet`, async ({ page }) => {
    test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
    await prepare(page)
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.goto(`/_kit/states/${f.board}`)
    await settle(page)
    await page.waitForLoadState('networkidle')
    const { ratio, size } = await compareToBoardPng(page, `${f.board}.png`, {
      name: `p36-${f.board}`,
    })
    recordParity({
      board: f.board,
      group: 'P36 states',
      ratio,
      area: `full frame ${size}`,
      limit: f.limit,
      note: f.note,
    })
    console.log(`board-${f.board}: ${ratio.toFixed(4)}`)
    expect(ratio).toBeLessThanOrEqual(f.limit)
  })
}
