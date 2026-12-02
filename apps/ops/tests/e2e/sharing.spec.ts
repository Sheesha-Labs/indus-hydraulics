import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'
import type { ClientLinkWorldOut } from '../support/client-link-world'
import { PERSON_UA } from '../support/client-scan'
import { runStep } from '../support/steps'

/**
 * S18-T06 · Sharing controls (board 232) on the client-link world with an order: the share toggle, copy, regenerate
 * (the old URL shows "This link has expired" at once), the expiry, revoke ("No longer available"), the open history
 * with device and city (never "forwarded"), the order's other documents, and every change in the activity log.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

const tag = `s18h${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'e2e-s18')
let w: ClientLinkWorldOut

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(
    file,
    JSON.stringify({ tag, ref: `ENQ-2103-${String(Date.now()).slice(-6)}`, documents: true })
  )
  w = runStep('client-link-world', file) as unknown as ClientLinkWorldOut
})

test.afterAll(async () => {
  runStep('quotation-sequence', 'off')
  await db.mailbox.updateMany({
    where: { address: `sales-${tag}@example.test`, role: 'client' },
    data: { role: 'personal' },
  })
})

test('@b232 open history, copy, expiry, regenerate and revoke act on the next request', async ({
  page,
  browser,
  signedInAs,
}) => {
  // Two opens from the client, one from another place: the history says "New device", never "forwarded".
  const client = await browser.newContext({ userAgent: PERSON_UA })
  const cp = await client.newPage()
  await cp.goto(w.path)
  await client.close()
  const other = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    extraHTTPHeaders: { 'x-vercel-ip-city': 'Abu%20Dhabi', 'x-vercel-ip-country': 'AE' },
  })
  await (await other.newPage()).goto(w.path)
  await other.close()
  await expect
    .poll(() => db.shareLinkEvent.count({ where: { linkId: w.linkId, kind: 'opened' } }), {
      timeout: 30_000,
    })
    .toBe(2)

  await signedInAs('owner')
  await page.goto(`/documents/${w.documentId}/share`)
  const main = page.locator('#content')
  await expect(main.getByRole('heading', { level: 1, name: 'Share online' })).toBeVisible()
  await expect(main.getByText(`Quotations / ${w.number}`)).toBeVisible()
  await expect(main.getByRole('switch', { name: 'Share online' })).toBeChecked()
  await expect(main.getByText('On by default for quotations')).toBeVisible()
  const history = main.locator('[data-part="open-history"]')
  await expect(history.getByText(/^Opened 2×/)).toBeVisible()
  await expect(history.getByText('New device · Abu Dhabi, AE')).toBeVisible()
  await expect(history.getByText(/forward/i)).toHaveCount(0)
  await expect(
    main.getByRole('region', { name: 'Other documents' }).getByRole('listitem')
  ).toHaveCount(5)
  const a11y = await new AxeBuilder({ page }).include('#content').analyze()
  expect(a11y.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual(
    []
  )

  // Copy link: a re-signed URL of the same row.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await main.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.getByText('Link copied')).toBeVisible()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(new URL(copied).pathname.split('/')[1]).toBe('q')

  // Expiry: 30 days.
  await main.getByLabel('Link expiry').selectOption('30')
  await expect
    .poll(
      async () => {
        const l = await db.shareLink.findUniqueOrThrow({ where: { id: w.linkId } })
        return Math.round((l.expiresAt.getTime() - Date.now()) / 86_400_000)
      },
      { timeout: 30_000 }
    )
    .toBe(30)

  // Regenerate: the old URL shows "This link has expired" on its next request.
  await main.getByRole('button', { name: 'Regenerate' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Regenerate' }).click()
  await expect
    .poll(async () => (await db.shareLink.findUniqueOrThrow({ where: { id: w.linkId } })).status, {
      timeout: 30_000,
    })
    .toBe('regenerated')
  const anon = await browser.newContext({ userAgent: PERSON_UA })
  const ap = await anon.newPage()
  await ap.goto(w.path)
  await expect(ap.locator('#content h1')).toHaveText('This link has expired')

  // Revoke the new one, with a reason: "No longer available".
  await page.reload()
  const fresh = await db.shareLink.findFirstOrThrow({
    where: { documentId: w.documentId, status: 'active' },
  })
  await main.getByRole('button', { name: 'Revoke' }).click()
  const dlg = page.getByRole('alertdialog')
  await dlg.getByLabel('Reason (for the record)').fill('sent to the wrong person')
  await dlg.getByRole('button', { name: 'Revoke link' }).click()
  await expect
    .poll(async () => (await db.shareLink.findUniqueOrThrow({ where: { id: fresh.id } })).status, {
      timeout: 30_000,
    })
    .toBe('withdrawn')
  const copiedPath = new URL(copied).pathname
  await ap.goto(copiedPath)
  await expect(ap.locator('#content h1')).toHaveText('This link has expired')
  await anon.close()

  // Every change is in the activity log.
  const fields = await db.activityEvent.findMany({
    where: {
      subjectType: 'document',
      subjectId: w.documentId,
      field: { startsWith: 'share_link' },
    },
    select: { field: true, after: true },
  })
  expect(fields.map((f) => f.after)).toEqual(
    expect.arrayContaining(['active', 'regenerated', 'withdrawn'])
  )
  expect(fields.some((f) => f.field === 'share_link.expiresAt')).toBe(true)
})

test('@b232 sharing off withdraws the link; an order document turns on from Other documents', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/documents/${w.documentId}/share`)
  const main = page.locator('#content')
  await main.getByRole('switch', { name: 'Share online' }).click()
  await expect(main.getByRole('switch', { name: 'Share online' })).toBeChecked({ timeout: 30_000 })
  const live = await db.shareLink.findFirstOrThrow({
    where: { documentId: w.documentId, status: 'active' },
  })
  await main.getByRole('switch', { name: 'Share online' }).click()
  await expect(main.getByRole('switch', { name: 'Share online' })).not.toBeChecked({
    timeout: 30_000,
  })
  expect((await db.shareLink.findUniqueOrThrow({ where: { id: live.id } })).withdrawnReason).toBe(
    'sharing turned off'
  )
  const st = main.getByRole('switch', { name: `Share Order status ${w.order!.ref} online` })
  if (await st.isChecked()) {
    await st.click()
    await expect(st).not.toBeChecked({ timeout: 30_000 })
  }
  await st.click()
  await expect(st).toBeChecked({ timeout: 30_000 })
  expect(await db.shareLink.count({ where: { orderId: w.order!.id, status: 'active' } })).toBe(1)
})
