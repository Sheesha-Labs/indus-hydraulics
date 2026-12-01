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
 * S14-T03 · board 139: a quantity change and a line added in the same trade after the RFQ went out. Review shows
 * "Send an RFQ update" with the client change, who gets it (quoted · revise and add, asked · not yet quoted, out of
 * office · sent when back), the untouched groups and the effect; approving schedules one email per supplier in
 * their own thread with one undo.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const tag = `s14c${Date.now().toString(36)}`
let s: SentRfqSeed
let cardRef = ''

test.beforeAll(async () => {
  s = await seedSentRfq(db, {
    tag,
    ref: `ENQ-2086-${String(Date.now()).slice(-6)}`,
    sentDays: 6,
    recipients: [
      { supplier: 3, replyByDays: 4, status: 'quoted' },
      { supplier: 4, replyByDays: 4 },
      { supplier: 5, replyByDays: 4, status: 'auto_reply', outOfOfficeUntilDays: 5 },
    ],
  })
  const other = s.groups.find((g) => g.rfqId !== s.rfqId)!
  await db.supplierRfq.update({ where: { id: other.rfqId }, data: { status: 'sent' } })
  const first = await db.supplierRfqLine.findFirstOrThrow({
    where: { rfqId: s.rfqId },
    orderBy: { position: 'asc' },
    select: { lineId: true },
  })
  await db.supplierQuote.create({
    data: {
      enquiryId: s.enquiryId,
      supplierId: s.seed.supplierIds[3]!,
      rfqId: s.rfqId,
      recipientId: s.recipientIds[0]!,
      receivedAt: new Date(),
      lines: { create: { enquiryLineId: first.lineId, unitPrice: 12.5, qtyOffered: 6 } },
    },
  })
  const group = await db.supplierRfq.findUniqueOrThrow({
    where: { id: s.rfqId },
    select: { tradeGroupId: true },
  })
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const dir = join(process.cwd(), 'test-results', 'rfq-change')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}.json`)
  writeFileSync(
    file,
    JSON.stringify({
      enquiryId: s.enquiryId,
      userId: owner.id,
      mailboxId: s.purchaseMailboxId,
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
  const out = runStep('lines-change', file) as { cards: Array<{ ref: string; state: string }> }
  expect(out.cards).toHaveLength(1)
  cardRef = out.cards[0]!.ref
})

test('board 139 · the RFQ update reaches only the affected suppliers, in their threads', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/review?record=${encodeURIComponent(`enquiry:${s.enquiryId}`)}&card=${cardRef}`)
  const panel = page.locator('#content [data-built="review-follow-up-panel"]')
  await expect(panel).toBeVisible()
  const who = panel.getByRole('region', { name: 'Who gets it' })
  await expect(who.getByText(/^Quoted line \d+ · revise and add$/)).toBeVisible()
  await expect(who.getByText(/^Asked line \d+ · not yet quoted$/)).toBeVisible()
  await expect(who.getByText(/^Out of office; sent when back on /)).toBeVisible()
  await expect(
    who.getByText(/are untouched: no message\.$|is untouched: no message\.$/)
  ).toBeVisible()
  await expect(
    panel.getByRole('region', { name: 'Effect' }).getByText(/awaiting revision” on Compare\.$/)
  ).toBeVisible()
  const card = page.locator(`#content #proposal-${cardRef}`)
  await expect(
    card.getByText(
      /Further to our RFQ, please revise line 1 quantity to 30 pcs and please also quote:/
    )
  ).toBeVisible()

  const axe = await new AxeBuilder({ page })
    .include('[data-built="review-follow-up-panel"]')
    .analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])

  await card.locator('[data-verb="approve"]').click()
  await expect
    .poll(async () =>
      db.outboundEmail.count({
        where: { kind: 'supplier_rfq_change', enquiryId: s.enquiryId, status: 'scheduled' },
      })
    )
    .toBe(3)
})

test.afterAll(async () => {
  await releaseSeedMailboxes(db)
})
