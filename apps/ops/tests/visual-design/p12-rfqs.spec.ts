import type { Page } from '@playwright/test'
import { opsDb as db } from '@indus/ops-db'
import { createHash } from 'node:crypto'
import { outboundContentHash } from '@indus/ops-core'
import {
  seedDrafts,
  seedGroups,
  seedSendCard,
  seedSourcing,
  seedTracker,
  type SourcingSeed,
} from '../../src/server/sourcing/testing/sourcing-seed'
import { expect, test } from '../signed-in'
import { prepare, settle } from '../visual/helpers'
import { compareToBoardPng, recordParity, type Mask } from './compare'
import { hasReference } from './reference'

/**
 * S12 · supplier RFQ boards (local design parity at 1440 × 940): 134 trade groups. Data is the neutral S12 seed
 * (eleven lines, five trades), so names, counts and dates differ from the board's; the sidebar is masked.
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

const tag = `s12p${Date.now().toString(36)}`
const PURCHASE = 'e2e-s12p-purchase@example.test'
const SALES = 'e2e-s12p-sales@example.test'
let seed: SourcingSeed
let groups: Awaited<ReturnType<typeof seedGroups>> = []
let drafts: Awaited<ReturnType<typeof seedDrafts>> = []
let cardRef = ''
let trackerRef = ''

export const sha = (s: string) => createHash('sha256').update(s).digest('hex')

test.beforeAll(async () => {
  seed = await seedSourcing(db, { tag, ref: `ENQ-2093-${String(Date.now()).slice(-6)}` })
  groups = await seedGroups(db, seed)
  const purchase =
    (await db.mailbox.findFirst({ where: { address: PURCHASE }, select: { id: true } })) ??
    (await db.mailbox.create({
      data: {
        address: PURCHASE,
        displayName: 'Purchase',
        role: 'supplier',
        status: 'live',
        canSend: true,
      },
      select: { id: true },
    }))
  drafts = await seedDrafts(db, {
    rfqId: groups.find((g) => g.name === 'Bearings')!.rfqId,
    supplierIds: seed.supplierIds.slice(0, 3),
    purchaseMailboxId: purchase.id,
    salesAddress: SALES,
    contentHash: (c) => outboundContentHash(c, sha),
  })
  cardRef = (
    await seedSendCard(db, { rfqId: groups.find((g) => g.name === 'Bearings')!.rfqId, tag })
  ).ref
  // Board 137 reads its own enquiry: every recipient status after a week of sending.
  const t = await seedSourcing(db, {
    tag: `${tag}t`,
    ref: `ENQ-2093-${String(Date.now() + 7).slice(-6)}`,
  })
  await seedTracker(db, t, await seedGroups(db, t), {
    tag: `${tag}t`,
    purchaseMailboxId: purchase.id,
  })
  trackerRef = t.ref
})

const FRAMES = [
  {
    board: '134',
    path: () => `/enquiries/${seed.ref}/suppliers`,
    limit: 0.12,
    note: 'Neutral seed data (client, title, refs, dates and supplier names differ); select checkboxes and the per-line move menu are added for keyboard and split/merge; the rail adds a group-name field; no shortlist yet on the seed, so groups read "None known · Find suppliers"; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '135',
    path: () =>
      `/enquiries/${seed.ref}/rfqs/${groups.find((g) => g.name === 'Bearings')!.ref}?supplier=${drafts[2]!.supplierId}`,
    limit: 0.12,
    note: 'Neutral seed (supplier, addresses, lines); the opener is the generic one (the seed supplier has no website), so "Why this sentence" says so; no attachments on the seed draft; the switches are Toggle rows where the board draws radio cards, plus target price and alternative make; Edit this email / Redraft under the email; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '136',
    path: () =>
      `/enquiries/${seed.ref}/rfqs/${groups.find((g) => g.name === 'Bearings')!.ref}?view=plan`,
    limit: 0.12,
    note: 'The Send card is the one Review ProposalCard (ADR-09): the plan table sits after the checks (the board puts it first) and the card carries its reasons; send times are the seed card’s; the level chip reads the seeded level; no after-approve bar until approved; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '105',
    path: () => `/review?record=${encodeURIComponent(`enquiry:${seed.enquiryId}`)}&card=${cardRef}`,
    limit: 0.14,
    note: 'Review filtered to the seed enquiry (the local queue holds other specs’ cards); the card is the one ProposalCard with the plan table where the board lists suppliers with reasons and ×; take-off and add live in the preview panel; the A4 is the neutral seed’s with an empty company profile; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '63',
    path: () => `/enquiries/${seed.ref}/rfqs/${groups.find((g) => g.name === 'Bearings')!.ref}`,
    limit: 0.14,
    note: 'Neutral seed and letterhead (the local company profile is empty, so the A4 header is plain); one segment per supplier; the switches are Toggle rows (A4 PDF, cleaned datasheet, alternative make, target price) where the board lists validity first; validity is always asked; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '137',
    path: () => `/enquiries/${trackerRef}/rfqs`,
    limit: 0.12,
    note: 'Neutral tracker seed (ten recipients on four refs and one group waiting for research; the withdrawn supplier sits on the screens ref where the board shows it on its own ref); dates relative to today; the header comes from the cockpit; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
] as const

for (const f of FRAMES) {
  test(`board-${f.board} · P12 RFQ parity`, async ({ page, signedInAs }) => {
    test.skip(!hasReference(), 'design reference not available ($OPS_DESIGN_REF_DIR)')
    await signedInAs('owner')
    await prepare(page)
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.goto(f.path())
    await settle(page)
    await page.waitForLoadState('networkidle')
    const masks = await boxesOf(page, f.masks)
    const { ratio, size } = await compareToBoardPng(page, `${f.board}.png`, {
      name: `p12-${f.board}`,
      masks,
    })
    recordParity({
      board: f.board,
      group: 'P12 supplier RFQs',
      ratio,
      area: `full frame ${size}, ${masks.length} masks`,
      limit: f.limit,
      note: f.note,
    })
    console.log(`board-${f.board}: ${ratio.toFixed(4)}`)
    expect(ratio).toBeLessThanOrEqual(f.limit)
  })
}
