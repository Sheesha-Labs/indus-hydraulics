import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import {
  releaseSeedMailboxes,
  seedChaseHistory,
  seedSentRfq,
  type SentRfqSeed,
} from '../../src/server/sourcing/testing/chasing-seed'
import { expect, test } from '../signed-in'
import { runStep } from '../support/steps'

/**
 * S14-T02 · board 138 Chasing. One RFQ sent to three suppliers: one chased three times with no reply (escalated,
 * with an out-of-office and a stand-in), one overdue (chaser 1 waiting in Review), one not yet due. The Chasing view
 * lists them with the next chaser in their zone and approves the waiting chaser on its own; the supplier's page
 * shows the timeline, the last chaser, the out-of-office notes, the rule and the escalation card, and "Call them"
 * gives the Owner a call task and stops the chasers.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const tag = `s14e${Date.now().toString(36)}`
let s: SentRfqSeed
let enquiryRef = ''
let rfqRef = ''
let escalated: { recipientId: string; supplierId: string }

test.beforeAll(async () => {
  s = await seedSentRfq(db, {
    tag,
    ref: `ENQ-2093-${String(Date.now()).slice(-6)}`,
    sentDays: 12,
    recipients: [
      { supplier: 3, replyByDays: -8 },
      { supplier: 4, replyByDays: -6 },
      { supplier: 5, replyByDays: 4, timezone: 'Asia/Tokyo' },
    ],
  })
  enquiryRef = s.seed.ref
  rfqRef = (
    await db.supplierRfq.findUniqueOrThrow({ where: { id: s.rfqId }, select: { ref: true } })
  ).ref
  escalated = await seedChaseHistory(db, s, 0, { tag, sent: 3, outOfOffice: true })
  const out = runStep('chase-plan', s.rfqId) as { cards: Array<{ state: string }> }
  expect(out.cards.map((c) => c.state).sort()).toEqual(['proposed', 'proposed'])
})

test('board 138 · the Chasing view approves the waiting chaser on its own', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${enquiryRef}/rfqs?view=chasing`)
  const view = page.locator('[data-part="chasing"]')
  await expect(view).toBeVisible()
  const table = view.getByRole('table', { name: 'Suppliers being chased' })
  await expect(table.getByRole('row')).toHaveCount(4)
  await expect(table.getByText('Escalated', { exact: true })).toBeVisible()
  await expect(table.getByText(/^(Mon|Tue|Wed|Thu|Fri) 09:00 Tokyo = /)).toBeVisible()
  const approve = view.getByRole('button', { name: /^Approve/ })
  await expect(approve).toBeDisabled()
  const boxes = table.getByRole('checkbox')
  await expect(boxes).toHaveCount(1)
  await boxes.first().check()
  await expect(approve).toHaveText('Approve 1 chaser')

  const axe = await new AxeBuilder({ page }).include('[data-part="chasing"]').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])

  await approve.click()
  await expect(view.getByRole('status')).toContainText('1 chaser card approved')
  await expect
    .poll(async () =>
      db.outboundEmail.count({
        where: { kind: 'supplier_chaser', subjectId: s.recipientIds[1]!, status: 'scheduled' },
      })
    )
    .toBe(1)
})

test('board 138 · the supplier page: timeline, rule and "Call them" stops the chasers', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${enquiryRef}/rfqs/${rfqRef}/${escalated.supplierId}`)
  const built = page.locator('[data-built="rfq-chasing"]')
  await expect(built).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('· no reply')
  const timeline = page.getByRole('region', { name: 'Timeline' })
  for (const t of [
    'RFQ sent from purchase@',
    'Reply-by',
    'Chaser 1 sent',
    'Chaser 3 sent · no reply',
  ])
    await expect(timeline.getByText(t, { exact: true })).toBeVisible()
  await expect(timeline.getByText(/^Escalated to /)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Chaser 3 · in the same thread' })).toBeVisible()
  await expect(
    page.locator('#content').getByText('Proposed as a CC on the next message')
  ).toBeVisible()
  const rule = page.getByRole('region', { name: 'Rule' })
  await expect(rule.getByText('1 working day after reply-by')).toBeVisible()
  await expect(rule.getByText('every 2 working days')).toBeVisible()
  await expect(rule.getByText('after 3 chasers')).toBeVisible()
  await expect(rule.getByRole('link', { name: 'Change in Autopilot ↗' })).toHaveAttribute(
    'href',
    '/assistant/autopilot?action=chase_suppliers'
  )

  const axe = await new AxeBuilder({ page }).include('[data-built="rfq-chasing"]').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])

  const next = page.getByRole('complementary', { name: 'Next step' })
  await expect(next.getByText(/chasers, no reply\. What next\?/)).toBeVisible()
  await next.getByRole('radio', { name: /Call them/ }).check()
  await next.getByRole('button', { name: 'Approve' }).click()
  await expect
    .poll(async () =>
      db.task.count({ where: { subjectId: escalated.recipientId, kind: 'call', status: 'open' } })
    )
    .toBe(1)
  expect(
    await db.task.count({
      where: { subjectId: escalated.recipientId, kind: 'follow_up', status: 'done' },
    })
  ).toBe(1)
  expect(
    await db.rfqChaser.count({
      where: { recipientId: escalated.recipientId, status: { in: ['planned', 'proposed'] } },
    })
  ).toBe(0)
})

test.afterAll(async () => {
  await releaseSeedMailboxes(db)
})
