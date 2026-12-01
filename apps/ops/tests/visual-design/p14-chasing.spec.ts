import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { opsDb as db } from '@indus/ops-db'
import {
  releaseSeedMailboxes,
  seedChaseHistory,
  seedClientThread,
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
let c: SentRfqSeed
let changeCard = ''
let w: SentRfqSeed
let withdrawCard = ''
let q: SentRfqSeed
let relayCard = ''
let qw: SentRfqSeed

/** Boards 64 and 108: supplier questions down the real path (tests/support/question-world.ts). */
async function questionInput(x: SentRfqSeed, t: string): Promise<string> {
  const client = await seedClientThread(db, x, t)
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const dir = join(process.cwd(), 'test-results', 'p14')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${t}-questions.json`)
  writeFileSync(
    file,
    JSON.stringify({
      tag: t,
      enquiryId: x.enquiryId,
      rfqId: x.rfqId,
      recipientIds: x.recipientIds,
      threadIds: x.threadIds,
      purchaseMailboxId: x.purchaseMailboxId,
      salesMailboxId: x.salesMailboxId,
      clientThreadId: client.threadId,
      contactEmail: client.contactEmail,
      ownerId: owner.id,
    })
  )
  return file
}

async function seedQuestions(): Promise<void> {
  qw = await seedSentRfq(db, {
    tag: `${tag}x`,
    ref: `ENQ-2091-${String(Date.now() + 17).slice(-6)}`,
    recipients: [
      { supplier: 5, replyByDays: 3 },
      { supplier: 6, replyByDays: 3 },
    ],
  })
  runStep('question-world', await questionInput(qw, `${tag}x`))
  q = await seedSentRfq(db, {
    tag: `${tag}q`,
    ref: `ENQ-2091-${String(Date.now() + 13).slice(-6)}`,
    recipients: [
      { supplier: 3, replyByDays: 3 },
      { supplier: 4, replyByDays: 3 },
    ],
  })
  relayCard = (runStep('relay-card', await questionInput(q, `${tag}q`)) as { relayRef: string })
    .relayRef
}

/** Board 140: every line of a sent RFQ dropped; the withdrawal card. */
async function seedWithdraw(): Promise<void> {
  w = await seedSentRfq(db, {
    tag: `${tag}w`,
    ref: `ENQ-2091-${String(Date.now() + 11).slice(-6)}`,
    recipients: [{ supplier: 7, replyByDays: 3 }],
    group: 'Shale-shaker screens',
  })
  const rl = await db.supplierRfqLine.findMany({
    where: { rfqId: w.rfqId },
    select: { lineId: true },
  })
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const dir = join(process.cwd(), 'test-results', 'p14')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-withdraw.json`)
  writeFileSync(
    file,
    JSON.stringify({
      enquiryId: w.enquiryId,
      userId: owner.id,
      mailboxId: w.purchaseMailboxId,
      edits: rl.map((l) => ({ kind: 'drop_lines', lineId: l.lineId })),
    })
  )
  withdrawCard = (runStep('lines-change', file) as { cards: Array<{ ref: string }> }).cards[0]!.ref
}

/** Board 139: a quantity change and an added line on a sent RFQ, through the person's change and ops.rfq.change. */
async function seedChange(): Promise<void> {
  c = await seedSentRfq(db, {
    tag: `${tag}c`,
    ref: `ENQ-2091-${String(Date.now() + 7).slice(-6)}`,
    sentDays: 6,
    recipients: [
      { supplier: 3, replyByDays: 4, status: 'quoted' },
      { supplier: 4, replyByDays: 4 },
      { supplier: 5, replyByDays: 4, status: 'auto_reply', outOfOfficeUntilDays: 5 },
    ],
  })
  for (const g of c.groups.filter((x) => x.rfqId !== c.rfqId))
    await db.supplierRfq.update({ where: { id: g.rfqId }, data: { status: 'sent' } })
  const first = await db.supplierRfqLine.findFirstOrThrow({
    where: { rfqId: c.rfqId },
    orderBy: { position: 'asc' },
    select: { lineId: true },
  })
  await db.supplierQuote.create({
    data: {
      enquiryId: c.enquiryId,
      supplierId: c.seed.supplierIds[3]!,
      rfqId: c.rfqId,
      recipientId: c.recipientIds[0]!,
      receivedAt: new Date(),
      lines: { create: { enquiryLineId: first.lineId, unitPrice: 12.5, qtyOffered: 6 } },
    },
  })
  const group = await db.supplierRfq.findUniqueOrThrow({
    where: { id: c.rfqId },
    select: { tradeGroupId: true },
  })
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const dir = join(process.cwd(), 'test-results', 'p14')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-change.json`)
  writeFileSync(
    file,
    JSON.stringify({
      enquiryId: c.enquiryId,
      userId: owner.id,
      mailboxId: c.purchaseMailboxId,
      edits: [
        { kind: 'change_quantity', lineId: first.lineId, qty: '30' },
        {
          kind: 'add_lines',
          tradeGroupId: group.tradeGroupId,
          description: 'Housing seal for limit switch',
          qty: '2',
          uom: 'pcs',
        },
      ],
    })
  )
  changeCard = (runStep('lines-change', file) as { cards: Array<{ ref: string }> }).cards[0]!.ref
}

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
  await seedChange()
  await seedWithdraw()
  await seedQuestions()
})

const FRAMES = [
  {
    board: '64',
    path: () => `/enquiries/${qw.seed.ref}/questions`,
    limit: 0.16,
    note: 'Neutral S14 seed (four questions down the real path: shared back, answered by Indus, with the client, new); the selected question is the newest; names, refs and dates differ; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '108',
    path: () => `/review?record=${encodeURIComponent(`enquiry:${q.enquiryId}`)}&card=${relayCard}`,
    limit: 0.16,
    note: 'Review keeps the one ProposalCard: the kit preview shows the email as text lines (as every email card since S05) where the board draws the full Email part, and the rewrite table sits in the card aside in the stream and puts the source emails and open questions in the wide rail (as boards 105, 125, 139); neutral seed names; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '138',
    path: () => `/enquiries/${s.seed.ref}/rfqs/${rfqRef}/${escalatedSupplier}`,
    limit: 0.12,
    note: 'Neutral S14 seed (supplier, refs, dates and the stand-in differ); the out-of-office card is this supplier’s own (the board shows another supplier’s); the escalation card is the one Review ProposalCard with its options; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '139',
    path: () => `/review?record=${encodeURIComponent(`enquiry:${c.enquiryId}`)}&card=${changeCard}`,
    limit: 0.16,
    note: 'Review keeps the one ProposalCard (with the update email) in the stream and puts the client change, who gets it and the effect in the wide rail (as boards 105 and 125); neutral seed names; the change came from a person, so the cause quotes the change, not a client email; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '140',
    path: () =>
      `/review?record=${encodeURIComponent(`enquiry:${w.enquiryId}`)}&card=${withdrawCard}`,
    limit: 0.16,
    note: 'Review keeps the one ProposalCard (polite note preview and the How options) in the stream and puts Why, who and the effect in the wide rail (as boards 105, 125, 139); neutral seed names; the drop came from a person, so Why has no client quote; sidebar masked',
    masks: ['[data-part="sidebar"]'],
  },
  {
    board: '141',
    path: () => '/_kit/rfq-states',
    limit: 0.08,
    note: 'The states sheet with neutral names; each state also renders live in its owner screen (tracker, RFQs tab banners, Mail, Today)',
    masks: [],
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

test.afterAll(async () => {
  await releaseSeedMailboxes(db)
})
