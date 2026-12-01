import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import {
  releaseSeedMailboxes,
  seedClientThread,
  seedSentRfq,
  type SentRfqSeed,
} from '../../src/server/sourcing/testing/chasing-seed'
import { expect, test } from '../signed-in'
import { runStep } from '../support/steps'

/**
 * S14-T05/T06 · board 64 (questions from suppliers) and board 108 (relay to the client). Two suppliers on one RFQ
 * ask about lines 1 and 2; the relay card waits in Review with the source emails and the open questions; on a
 * second enquiry the whole loop has run (relayed, answered by the client, shared back; one answered by Indus;
 * one still new) and the Questions tab shows each with its chip, the thread and the effect.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

const tag = `s14r${Date.now().toString(36)}`
let relay: SentRfqSeed
let relayRef = ''
let world: SentRfqSeed

async function input(s: SentRfqSeed, t: string): Promise<string> {
  const client = await seedClientThread(db, s, t)
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const dir = join(process.cwd(), 'test-results', 's14q')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${t}.json`)
  writeFileSync(
    file,
    JSON.stringify({
      tag: t,
      enquiryId: s.enquiryId,
      rfqId: s.rfqId,
      recipientIds: s.recipientIds,
      threadIds: s.threadIds,
      purchaseMailboxId: s.purchaseMailboxId,
      salesMailboxId: s.salesMailboxId,
      clientThreadId: client.threadId,
      contactEmail: client.contactEmail,
      ownerId: owner.id,
    })
  )
  return file
}

test.beforeAll(async () => {
  relay = await seedSentRfq(db, {
    tag: `${tag}a`,
    ref: `ENQ-2094-${String(Date.now()).slice(-6)}`,
    recipients: [
      { supplier: 3, replyByDays: 3 },
      { supplier: 4, replyByDays: 3 },
    ],
  })
  relayRef = (runStep('relay-card', await input(relay, `${tag}a`)) as { relayRef: string }).relayRef
  world = await seedSentRfq(db, {
    tag: `${tag}b`,
    ref: `ENQ-2094-${String(Date.now() + 3).slice(-6)}`,
    recipients: [
      { supplier: 5, replyByDays: 3 },
      { supplier: 6, replyByDays: 3 },
    ],
  })
  runStep('question-world', await input(world, `${tag}b`))
})

test.afterAll(async () => {
  await releaseSeedMailboxes(db)
  for (const s of [relay, world].filter(Boolean)) {
    await db.outboundEmail.updateMany({
      where: { enquiryId: s.enquiryId, status: { in: ['scheduled', 'held'] } },
      data: { status: 'cancelled' },
    })
    await db.assistantAction.updateMany({
      where: { enquiryId: s.enquiryId, state: { in: ['proposed', 'later'] } },
      data: { state: 'cancelled' },
    })
  }
})

test('board 108 · the relay card: one email to the client, names removed, the sources beside it', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(
    `/review?record=${encodeURIComponent(`enquiry:${relay.enquiryId}`)}&card=${relayRef}`
  )
  // A cold dev server can briefly hold a second copy of the page outside #content.
  const main = page.locator('#content')
  const table = main.locator('[data-part="relay-table"]')
  await expect(table).toBeVisible()
  await expect(main.getByText(/2 questions from 2 suppliers in one email\.$/)).toBeVisible()
  await expect(main.getByText('Supplier names and references removed')).toBeVisible()
  await expect(main.getByRole('region', { name: 'Open questions on this enquiry' })).toBeVisible()
  const sources = main.getByRole('region', { name: /^From / })
  await expect(sources).toHaveCount(2)

  const axe = await new AxeBuilder({ page }).include('[data-part="relay-table"]').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])

  // The internal column names the suppliers; nothing in the client-bound email does.
  const names = await db.company.findMany({
    where: { id: { in: [relay.seed.supplierIds[3]!, relay.seed.supplierIds[4]!] } },
    select: { name: true },
  })
  const a = await db.assistantAction.findFirstOrThrow({
    where: { ref: relayRef },
    select: { preview: true },
  })
  const email = a.preview as { subject: string; text: string }
  for (const n of names) {
    await expect(table.getByText(n.name).first()).toBeVisible()
    expect(`${email.subject}\n${email.text}`).not.toContain(n.name)
  }
})

test('board 64 · questions from suppliers: chips, the thread, the effect and the routing', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${world.seed.ref}/questions`)
  const view = page.locator('[data-part="supplier-questions"]')
  await expect(view).toBeVisible()
  const nav = view.getByRole('navigation', { name: 'Supplier questions' })
  await expect(nav.getByText('Shared with 2', { exact: true })).toBeVisible()
  await expect(nav.getByText('Answered by Indus', { exact: true })).toBeVisible()
  await expect(nav.getByText(/^With client · \d+ days?$/)).toBeVisible()
  await expect(nav.getByText('New', { exact: true })).toBeVisible()
  await expect(view.getByRole('list', { name: 'What happened' })).toBeVisible()
  await expect(view.getByRole('complementary', { name: 'Effect' })).toBeVisible()
  await expect(view.locator('[data-part="question-routing"]')).toBeVisible()

  const axe = await new AxeBuilder({ page }).include('[data-part="supplier-questions"]').analyze()
  expect(axe.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual([])

  const rows = await db.supplierQuestion.findMany({
    where: { recipient: { rfq: { enquiryId: world.enquiryId } } },
    select: { status: true, answerSource: true },
  })
  expect(rows.map((r) => r.status).sort()).toEqual([
    'received',
    'relayed',
    'shared_back',
    'shared_back',
  ])
  expect(
    rows
      .filter((r) => r.answerSource)
      .map((r) => r.answerSource)
      .sort()
  ).toEqual(['client', 'indus'])
})
