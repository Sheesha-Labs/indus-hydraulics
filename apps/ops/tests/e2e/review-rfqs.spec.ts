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
 * S12-T06 · board-105: the Send supplier RFQs card in Review with "Preview · per supplier" beside it — one tab per
 * supplier (arrow keys move between them), the email as it will go, the A4 RFQ and the identifier check; a supplier
 * taken off and one added (each redrafts the RFQ). axe clean.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(150_000)

const tag = `s12rv${Date.now().toString(36)}`
const PURCHASE = 'e2e-s12rv-purchase@example.test'
const SALES = 'e2e-s12rv-sales@example.test'
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
let cardRef = ''
let enquiryId = ''
let rfqId = ''
let extraId = ''

test.beforeAll(async () => {
  const seed = await seedSourcing(db, {
    tag,
    isolateTrades: true,
    ref: `ENQ-2088-${String(Date.now()).slice(-6)}`,
  })
  enquiryId = seed.enquiryId
  const groups = await seedGroups(db, seed)
  rfqId = groups.find((g) => g.name === 'Bearings')!.rfqId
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
  await seedDrafts(db, {
    rfqId,
    supplierIds: seed.supplierIds.slice(0, 3),
    purchaseMailboxId: purchase.id,
    salesAddress: SALES,
    contentHash: (c) => outboundContentHash(c, sha),
  })
  extraId = (
    await db.company.create({
      data: {
        name: `Sample Bearing Stockist ${tag}`,
        isSupplier: true,
        country: 'AE',
        supplierProfile: { create: { type: 'stockist', tier: 'approved' } },
        contacts: { create: { email: `sales@extra-${tag}.example`, sourceKind: 'manual' } },
        lineCards: { create: { tradeId: seed.tradeIds[0]! } },
      },
      select: { id: true },
    })
  ).id
  cardRef = (await seedSendCard(db, { rfqId, tag })).ref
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
})

test('board-105 · per-supplier preview beside the card; take one off; add one', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  // The local queue holds other specs' cards: open this enquiry's (Review's record filter).
  await page.goto(`/review?record=${encodeURIComponent(`enquiry:${enquiryId}`)}&card=${cardRef}`)
  const panel = page.locator('[data-built="review-rfq-panel"]')
  await expect(panel).toBeVisible()
  await expect(panel.getByText('Preview · per supplier')).toBeVisible()
  const tabs = panel.getByRole('tab')
  await expect(tabs).toHaveCount(3)
  await tabs.first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(panel.getByText('Identifier check · board 63 rules')).toBeVisible()
  await expect(panel.getByText('No client name, domain or reference')).toBeVisible()

  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )

  await panel.getByRole('button', { name: /^Take .* off this RFQ$/ }).click()
  await expect
    .poll(async () => db.supplierRfqRecipient.count({ where: { rfqId, removedAt: { not: null } } }))
    .toBe(1)

  await panel.getByLabel('Supplier to add').selectOption(extraId)
  await panel.getByRole('button', { name: 'Add', exact: true }).click()
  await expect
    .poll(async () =>
      db.supplierRfqRecipient.count({ where: { rfqId, supplierId: extraId, removedAt: null } })
    )
    .toBe(1)
})
