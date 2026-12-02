import AxeBuilder from '@axe-core/playwright'
import { createHash } from 'node:crypto'
import { outboundContentHash } from '@indus/ops-core'
import { opsDb as db } from '@indus/ops-db'
import {
  seedDrafts,
  seedGroups,
  seedSendCard,
  seedSourcing,
} from '../../src/server/sourcing/testing/sourcing-seed'
import { expect, test } from '../signed-in'

/**
 * S12-T05 · board 136 "rfq send": the Send card on the RFQ's plan view shows each supplier with its send time;
 * Approve schedules all three drafts at once (one undo window, the server's countdown); Undo cancels them all and
 * the card comes back; approving again schedules them again. Then board 63 shows the A4 RFQ and the identifier
 * panel, and board 135 one supplier's draft. Sends never leave locally (the Inngest stub runs nothing).
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(150_000)

const tag = `s12snd${Date.now().toString(36)}`
const PURCHASE = 'e2e-s12snd-purchase@example.test'
const SALES = 'e2e-s12snd-sales@example.test'
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
let enquiryRef = ''
let rfqRef = ''
let rfqId = ''
let drafts: Awaited<ReturnType<typeof seedDrafts>> = []

test.beforeAll(async () => {
  const seed = await seedSourcing(db, { tag, ref: `ENQ-2089-${String(Date.now()).slice(-6)}` })
  enquiryRef = seed.ref
  const groups = await seedGroups(db, seed)
  const g = groups.find((x) => x.name === 'Bearings')!
  rfqRef = g.ref
  rfqId = g.rfqId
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
    rfqId,
    supplierIds: seed.supplierIds.slice(0, 3),
    purchaseMailboxId: purchase.id,
    salesAddress: SALES,
    contentHash: (c) => outboundContentHash(c, sha),
  })
  await seedSendCard(db, { rfqId, tag })
})

test.afterAll(async () => {
  await db.assistantAction.updateMany({
    where: {
      actionKey: 'send_supplier_rfqs',
      subjectId: rfqId,
      state: { in: ['proposed', 'later'] },
    },
    data: { state: 'cancelled' },
  })
  await db.outboundEmail.updateMany({
    where: {
      subjectType: 'supplier_rfq_recipient',
      subjectId: { in: drafts.map((d) => d.recipientId) },
      status: { in: ['scheduled', 'draft'] },
    },
    data: { status: 'cancelled' },
  })
})

const statuses = async () =>
  (
    await db.outboundEmail.findMany({
      where: {
        subjectType: 'supplier_rfq_recipient',
        subjectId: { in: drafts.map((d) => d.recipientId) },
      },
      select: { status: true },
    })
  ).map((r) => r.status)

test('board-136 · rfq send: approve schedules all three, undo returns the card, approve again', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${enquiryRef}/rfqs/${rfqRef}?view=plan`)
  await expect(page.locator('[data-built="rfq-plan"]')).toBeVisible()
  await expect(page.getByRole('heading', { name: `Send ${rfqRef} · 3 suppliers` })).toBeVisible()
  await expect(page.getByText('Mon 09:00 Tokyo = 04:00 Dubai')).toBeVisible()
  await expect(page.getByText('First contact').first()).toBeVisible()

  await page
    .getByRole('button', { name: /^Approve/ })
    .first()
    .click()
  await expect(page.getByRole('button', { name: /Undo/ }).first()).toBeVisible()
  await expect.poll(statuses).toEqual(['scheduled', 'scheduled', 'scheduled'])
  const recips = await db.supplierRfqRecipient.findMany({
    where: { rfqId },
    select: { status: true },
  })
  expect(recips.every((r) => r.status === 'scheduled')).toBe(true)

  await page.getByRole('button', { name: /Undo/ }).first().click()
  await expect.poll(async () => (await statuses()).filter((s) => s === 'draft').length).toBe(3)
  expect((await statuses()).filter((s) => s === 'cancelled')).toHaveLength(3)

  await page.reload()
  await page
    .getByRole('button', { name: /^Approve/ })
    .first()
    .click()
  await expect.poll(async () => (await statuses()).filter((s) => s === 'scheduled').length).toBe(3)

  // The receipt toast slides and fades in; axe measures its contrast only once it has settled (as today.spec).
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )
})

test('board-63 and board-135 · the A4 RFQ with the identifier panel; one supplier’s draft', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${enquiryRef}/rfqs/${rfqRef}`)
  await expect(page.locator('[data-built="rfq-preview"]')).toBeVisible()
  await expect(page.getByText('Client identifiers')).toBeVisible()
  await expect(page.getByText('Shown as Dubai, UAE')).toBeVisible()
  await page.getByRole('link', { name: /Preview all/ }).click()
  await expect(page.locator('[data-built="rfq-draft"]')).toBeVisible()
  await expect(page.getByRole('heading', { name: /^RFQ to / })).toBeVisible()
  await expect(page.getByText('No client name, domain or reference')).toBeVisible()
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )
})
