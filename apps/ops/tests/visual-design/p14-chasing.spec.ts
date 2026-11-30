import type { Page } from '@playwright/test'
import { opsDb as db } from '@indus/ops-db'
import {
  seedChaseHistory,
  seedSentRfq,
  type SentRfqSeed,
} from '../../src/server/sourcing/testing/chasing-seed'
import { expect, test } from '../signed-in'
import { runStep } from '../support/steps'
import { prepare, settle } from '../visual/helpers'
import { compareToBoardPng, recordParity, type Mask } from './compare'
import { hasReference } from './reference'

/**
 * S14 · chasing, RFQ changes and question relay (local design parity at 1440 × 940). Data is the neutral S14 seed
 * (the S12 rig-spares enquiry, limit switches sent to three suppliers), so names, refs and dates differ from the
 * board's; the sidebar is masked.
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

const tag = `s14p${Date.now().toString(36)}`
let s: SentRfqSeed
let rfqRef = ''
let escalatedSupplier = ''

test.beforeAll(async () => {
  s = await seedSentRfq(db, {
    tag,
    ref: `ENQ-2091-${String(Date.now()).slice(-6)}`,
    sentDays: 17,
    recipients: [
      { supplier: 3, replyByDays: -7 },
      { supplier: 4, replyByDays: -6 },
      { supplier: 5, replyByDays: 4, timezone: 'Asia/Tokyo' },
    ],
  })
  rfqRef = (
    await db.supplierRfq.findUniqueOrThrow({ where: { id: s.rfqId }, select: { ref: true } })
  ).ref
  escalatedSupplier = (await seedChaseHistory(db, s, 0, { tag, sent: 3, outOfOffice: true }))
    .supplierId
  runStep('chase-plan', s.rfqId)
})

const FRAMES = [
  {
    board: '138',
    path: () => `/enquiries/${s.seed.ref}/rfqs/${rfqRef}/${escalatedSupplier}`,
    limit: 0.12,
    note: 'Neutral S14 seed (supplier, refs, dates and the stand-in differ); the out-of-office card is this supplier’s own (the board shows another supplier’s); the escalation card is the one Review ProposalCard with its options; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
] as const

for (const f of FRAMES) {
  test(`board-${f.board} · P14 chasing parity`, async ({ page, signedInAs }) => {
    test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
    await signedInAs('owner')
    await prepare(page)
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.goto(f.path())
    await settle(page)
    await page.waitForLoadState('networkidle')
    const masks = await boxesOf(page, f.masks)
    const { ratio, size } = await compareToBoardPng(page, `${f.board}.png`, {
      name: `p14-${f.board}`,
      masks,
    })
    recordParity({
      board: f.board,
      group: 'P14 chasing, changes and question relay',
      ratio,
      area: `full frame ${size}, ${masks.length} masks`,
      limit: f.limit,
      note: f.note,
    })
    console.log(`board-${f.board}: ${ratio.toFixed(4)}`)
    expect(ratio).toBeLessThanOrEqual(f.limit)
  })
}
