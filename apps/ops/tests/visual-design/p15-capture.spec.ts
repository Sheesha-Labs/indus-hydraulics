import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { opsDb as db } from '@indus/ops-db'
import { releaseSeedMailboxes } from '../../src/server/sourcing/testing/chasing-seed'
import { expect, test } from '../signed-in'
import { runStep } from '../support/steps'
import type { QuoteWorld } from '../support/quote-world'
import { prepare, settle } from '../visual/helpers'
import { compareToBoardPng, recordParity, type Mask } from './compare'
import { hasReference } from './reference'

/**
 * S15 · supplier quote capture (local design parity at 1440 × 940). Data is the neutral quote world
 * (tests/support/quote-world.ts): the S12 bearings group sent to four suppliers and their replies captured down
 * the real path with recorded model answers, so names, refs, figures and dates differ from the board's; the
 * sidebar is masked.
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

const tag = `s15p${Date.now().toString(36)}`
let w: QuoteWorld

test.beforeAll(async () => {
  const dir = join(process.cwd(), 'test-results', 'p15')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(file, JSON.stringify({ tag, ref: `ENQ-2092-${String(Date.now()).slice(-6)}` }))
  w = runStep('quote-world', file) as unknown as QuoteWorld
})

const FRAMES = [
  {
    board: '142',
    path: () => `/enquiries/${w.enquiryRef}/compare/quotes/${w.pdfQuoteId}`,
    limit: 0.16,
    note: 'Neutral quote world: the PDF quotation is drawn from its text layer (PDF units) with every captured value marked; four bearing lines; flags list only what this capture raised; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '143',
    path: () => `/review/quotes/${w.enquiryRef}`,
    limit: 0.16,
    note: 'Neutral quote world: the exceptions this world raised (per set of 2, MOQ above the ask, a one-digit look-alike), not the board’s five; the grid, cards, options and rule note as drawn; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '144',
    path: () => `/enquiries/${w.enquiryRef}/compare/states`,
    limit: 0.16,
    note: 'Neutral quote world: one supplier gives all four kinds (alternative, to follow, regret, condition), so the cards are that supplier’s; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '145',
    path: () => `/enquiries/${w.enquiryRef}/compare/quotes/${w.v2QuoteId}?v=2`,
    limit: 0.16,
    note: 'Neutral quote world (v1 three days before v2, prices and lead time changed); no quotation draft yet (S17), so the effect lists none and Rebuild has nothing to move; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '146',
    path: () => `/enquiries/${w.enquiryRef}/compare/validity`,
    limit: 0.16,
    note: 'Neutral quote world (AED, USD v2, EUR, JPY; decision date 20 days out, so every quote covers it); the board’s right card is #23 (S23) and is not drawn yet; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '147',
    path: () => '/_kit/quote-states',
    limit: 0.08,
    note: 'The states sheet with neutral names; each state also renders live in its owner screen (Review card, 142 sources and Unsure, Compare drop, Today task)',
    masks: [],
  },
] as const

for (const f of FRAMES) {
  test(`board-${f.board} · P11 quote capture parity`, async ({ page, signedInAs }) => {
    test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
    await signedInAs('owner')
    await prepare(page)
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.goto(f.path())
    await settle(page)
    await page.waitForLoadState('networkidle')
    const masks = await boxesOf(page, f.masks)
    const { ratio, size } = await compareToBoardPng(page, `${f.board}.png`, {
      name: `p15-${f.board}`,
      masks,
    })
    recordParity({
      board: f.board,
      group: 'P11 supplier quotes captured from email',
      ratio,
      area: `full frame ${size}, ${masks.length} masks`,
      limit: f.limit,
      note: f.note,
    })
    console.log(`board-${f.board}: ${ratio.toFixed(4)}`)
    expect(ratio).toBeLessThanOrEqual(f.limit)
  })
}

test.afterAll(async () => {
  await releaseSeedMailboxes(db)
})
