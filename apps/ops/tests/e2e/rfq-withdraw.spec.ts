import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import {
  releaseSeedMailboxes,
  seedSentRfq,
  type SentRfqSeed,
} from '../../src/server/sourcing/testing/chasing-seed'
import { expect, test } from '../signed-in'
import { runStep } from '../support/steps'

/**
 * S14-T04 · boards 140 and 141. Every line of a sent RFQ dropped: Review shows "Withdraw IH-RFQ-…" with Why, who and
 * the effect; "Close quietly" withdraws both suppliers without an email and the tracker reads Withdrawn. The board
 * 141 states sheet draws the six edge cases.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const tag = `s14x${Date.now().toString(36)}`
let s: SentRfqSeed
let cardRef = ''

test.beforeAll(async () => {
  s = await seedSentRfq(db, {
    tag,
    ref: `ENQ-2084-${String(Date.now()).slice(-6)}`,
    recipients: [
      { supplier: 3, replyByDays: 3 },
      { supplier: 4, replyByDays: 3 },
    ],
  })
  const rl = await db.supplierRfqLine.findMany({
    where: { rfqId: s.rfqId },
    select: { lineId: true },
  })
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const dir = join(process.cwd(), 'test-results', 'rfq-withdraw')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}.json`)
  writeFileSync(
    file,
    JSON.stringify({
      enquiryId: s.enquiryId,
      userId: owner.id,
      mailboxId: s.purchaseMailboxId,
      edits: rl.map((l) => ({ kind: 'drop_lines', lineId: l.lineId })),
    })
  )
  const out = runStep('lines-change', file) as { cards: Array<{ ref: string; state: string }> }
  expect(out.cards.map((c) => c.state)).toEqual(['proposed'])
  cardRef = out.cards[0]!.ref
})

test('board 140 · withdraw an RFQ quietly', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/review?record=${encodeURIComponent(`enquiry:${s.enquiryId}`)}&card=${cardRef}`)
  const panel = page.locator('#content [data-built="review-follow-up-panel"]')
  await expect(panel).toBeVisible()
  await expect(
    panel.getByRole('region', { name: 'Why' }).getByText(/^Client dropped lines? /)
  ).toBeVisible()
  await expect(
    panel.getByRole('region', { name: 'Effect' }).getByText('Chasers cancelled')
  ).toBeVisible()
  const card = page.locator(`#content #proposal-${cardRef}`)
  await expect(card.getByText(/^Withdraw IH-RFQ-/)).toBeVisible()
  await expect(card.getByRole('radio', { name: /Send a polite note/ })).toBeChecked()

  const axe = await new AxeBuilder({ page })
    .include('[data-built="review-follow-up-panel"]')
    .analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])

  await card.locator('label[data-part="option"]', { hasText: 'Close quietly' }).click()
  await expect(card.getByRole('radio', { name: /Close quietly/ })).toBeChecked()
  await card.locator('[data-verb="approve"]').click()
  await expect
    .poll(async () => (await db.supplierRfq.findUniqueOrThrow({ where: { id: s.rfqId } })).status)
    .toBe('withdrawn')
  expect(
    await db.outboundEmail.count({
      where: { kind: 'supplier_rfq_withdrawal', enquiryId: s.enquiryId, status: { not: 'draft' } },
    })
  ).toBe(0)

  await page.goto(`/enquiries/${s.seed.ref}/rfqs`)
  const table = page.getByRole('table', { name: 'Supplier RFQs' })
  await expect(table.getByText('Withdrawn', { exact: true }).first()).toBeVisible()
})

test('board 141 · the RFQ states sheet', async ({ page }) => {
  await page.goto('/_kit/rfq-states')
  for (const t of [
    'Bounced',
    'Sending limit hit',
    'Reply to sales@',
    'Reply to an old ref',
    'NDA or portal registration',
    'Reply in Chinese',
  ])
    await expect(page.getByRole('region', { name: t })).toBeVisible()
  await expect(page.getByText('purchase@ reached 500 sends today. 4 RFQs queued.')).toBeVisible()
  const axe = await new AxeBuilder({ page }).analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])
})

test.afterAll(async () => {
  await releaseSeedMailboxes(db)
})
