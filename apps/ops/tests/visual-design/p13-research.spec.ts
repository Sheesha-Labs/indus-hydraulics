import type { Page } from '@playwright/test'
import { opsDb as db } from '@indus/ops-db'
import {
  seedCoverage,
  seedEquivalenceCard,
  seedResearchSupplier,
  seedRun,
  type ResearchSeed,
  type RunSeed,
} from '../../src/server/sourcing/testing/research-seed'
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
let runSeed: ResearchSeed
let run: RunSeed
let cardRef = ''
let supplierId = ''

test.beforeAll(async () => {
  seed = await seedCoverage(db, { tag, ref: `ENQ-2092-${String(Date.now()).slice(-6)}` })
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  runSeed = await seedCoverage(db, {
    tag: `${tag}r`,
    ref: `ENQ-2092-${String(Date.now() + 3).slice(-6)}`,
  })
  run = await seedRun(db, runSeed, { tag: `${tag}r`, startedById: owner.id })
  cardRef = (await seedEquivalenceCard(db, runSeed, { tag: `${tag}r` })).ref
  supplierId = (
    await seedResearchSupplier(db, runSeed, run, { tag: `${tag}r`, addedById: owner.id })
  ).supplierId
})

const FRAMES = [
  {
    board: '122',
    path: () => `/enquiries/${seed.ref}/suppliers?gap=all`,
    limit: 0.12,
    note: 'Neutral seed (client, title, refs and supplier names differ); each group card has a checkbox to choose what the run covers; the group and panel Find suppliers buttons are secondary because the header Find suppliers is the one primary (one-primary rule); the strip keeps the overview sentence; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '123',
    path: () => `/enquiries/${runSeed.ref}/suppliers/research/${run.runId}`,
    limit: 0.12,
    note: 'Neutral run seed (supplier names, places and the started time differ); the last search text is shown under the rule as proof it is the spec only; the started-by initials are a count tag; candidates list thirteen rows where the board shows eleven; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '124',
    path: () => `/enquiries/${runSeed.ref}/suppliers/research/${run.runId}?group=${run.espGroupId}`,
    limit: 0.14,
    note: 'Neutral run seed (supplier names, places and contacts differ); Add to this RFQ is secondary on every card (the header Draft RFQ is the one primary); Not suitable asks for a reason inline; risk flags carry an evidence link; more candidates than the board, so the grid runs longer; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '125',
    path: () =>
      `/review?record=${encodeURIComponent(`enquiry:${runSeed.enquiryId}`)}&card=${cardRef}`,
    limit: 0.16,
    note: 'Review keeps the one ProposalCard in the stream and puts the line, the variants and the possible equivalents in the wide rail (the board draws the context left and the card right, as S12 board 105); neutral seed names; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '126',
    path: () => `/suppliers/${supplierId}`,
    limit: 0.14,
    note: 'The S10 supplier frame keeps its section tabs and Block above the 126 body (the board has no tabs); Promote to Trial is a link to the board 130 flow; a Confirm type control shows until a person confirms; neutral seed names and dates; sidebar masked',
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
