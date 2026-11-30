import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import {
  seedGroups,
  seedSourcing,
  seedTracker,
} from '../../src/server/sourcing/testing/sourcing-seed'
import { expect, test } from '../signed-in'

/**
 * S12-T07 · board 137: the RFQs tab lists every supplier on every ref with its status, the filter chips are links
 * (URL state) with the counts, opened tracking reads off and links to Sending rules, a withdrawn supplier reads
 * "not counted", every status is in the legend, and a row opens the supplier's thread in Mail.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const tag = `s12trk${Date.now().toString(36)}`
const PURCHASE = 'e2e-s12trk-purchase@example.test'
let enquiryRef = ''
let threads: Record<string, string> = {}

test.beforeAll(async () => {
  const seed = await seedSourcing(db, { tag, ref: `ENQ-2095-${String(Date.now()).slice(-6)}` })
  enquiryRef = seed.ref
  const groups = await seedGroups(db, seed)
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
  threads = (await seedTracker(db, seed, groups, { tag, purchaseMailboxId: purchase.id })).threadIds
})

test('board 137 · the RFQs tab tracks every supplier and opens a thread', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${enquiryRef}/rfqs`)
  const built = page.locator('[data-built="enquiry-rfqs"]')
  await expect(built).toBeVisible()
  const chips = page.getByRole('navigation', { name: 'Show' })
  await expect(chips.getByRole('link', { name: 'All 11' })).toHaveAttribute('aria-current', 'page')
  await expect(chips.getByRole('link', { name: 'Needs you 2' })).toBeVisible()
  await expect(chips.getByRole('link', { name: 'Waiting 5' })).toBeVisible()
  await expect(chips.getByRole('link', { name: 'Quoted 2' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Opened tracking: off/ })).toHaveAttribute(
    'href',
    '/settings/sending'
  )
  const table = page.getByRole('table', { name: 'Supplier RFQs' })
  await expect(table.getByRole('row')).toHaveCount(12) // header + 11
  await expect(table.getByText('Supplier blocked · not counted')).toBeVisible()
  await expect(table.getByText('Waiting for research')).toBeVisible()
  for (const word of ['Draft', 'Waiting approval', 'Opened?', 'No reply', 'Withdrawn'])
    await expect(built.getByText(word, { exact: true }).last()).toBeVisible()

  const axe = await new AxeBuilder({ page }).include('[data-built="enquiry-rfqs"]').analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )

  await chips.getByRole('link', { name: 'Needs you 2' }).click()
  await expect(page).toHaveURL(/\?filter=needs-you$/)
  await expect(table.getByRole('row')).toHaveCount(3)
  await expect(chips.getByRole('link', { name: 'Needs you 2' })).toHaveAttribute(
    'aria-current',
    'page'
  )

  await chips.getByRole('link', { name: 'Quoted 2' }).click()
  await expect(page).toHaveURL(/\?filter=quoted$/)
  await table.getByRole('link', { name: new RegExp(`Example Bearing Co ${tag}`) }).click()
  await expect(page).toHaveURL(new RegExp(`/mail/all/${threads.quoted}$`))
})
