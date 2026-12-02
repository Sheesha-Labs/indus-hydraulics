import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'
import type { ClientLinkWorldOut } from '../support/client-link-world'
import { runStep } from '../support/steps'
import { domScan, PERSON_UA } from '../support/client-scan'

/**
 * S18-T04 · order documents online and the order status page (board 230) on the client-link world with an order:
 * an OA, a proforma, a tax invoice and a delivery note issued from the neutral fixtures and shared, and the order's
 * status link. Each renders from its issued snapshot with the issued PDF; the proforma takes a payment advice that
 * becomes an unverified document and a task, never a payment.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

const tag = `s18d${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'e2e-s18')
let w: ClientLinkWorldOut
const TINY_PDF =
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(
    file,
    JSON.stringify({ tag, ref: `ENQ-2100-${String(Date.now()).slice(-6)}`, documents: true })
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

const EXPECT = {
  oa: { eyebrow: 'Order acknowledgement', facts: ['Your PO', 'Value'] },
  pi: { eyebrow: 'Proforma invoice', facts: ['Advance 30%'] },
  invoice: { eyebrow: 'Tax invoice', facts: ['Total', 'Advance received'] },
  dn: { eyebrow: 'Delivery note', facts: ['Delivered'] },
} as const

test('@b230 each order document renders its issued facts and PDF, nothing else', async ({
  browser,
  request,
}) => {
  const ctx = await browser.newContext({ userAgent: PERSON_UA })
  const page = await ctx.newPage()
  for (const key of ['oa', 'pi', 'invoice', 'dn'] as const) {
    const d = w.order!.docs[key]
    const res = await page.goto(d.path)
    expect(res?.status()).toBe(200)
    expect(res?.headers()['x-robots-tag']).toContain('noindex')
    const main = page.locator('#content')
    await expect(main.getByText(EXPECT[key].eyebrow, { exact: true })).toBeVisible()
    await expect(main.getByRole('heading', { level: 1, name: d.number })).toBeVisible()
    for (const f of EXPECT[key].facts)
      await expect(main.locator('[data-part="client-facts"]').getByText(f)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Download PDF' })).toBeVisible()
    expect(await domScan(page, w.forbidden)).toEqual([])
    const a11y = await new AxeBuilder({ page }).analyze()
    expect(a11y.violations.filter((v) => ['critical', 'serious'].includes(v.impact ?? ''))).toEqual(
      []
    )
    const pdf = await request.get(`/api/client/pdf/${d.path.split('/').pop()}`, {
      maxRedirects: 0,
      headers: { 'user-agent': PERSON_UA },
    })
    expect([200, 302]).toContain(pdf.status())
  }
  await expect(page.locator('#content').getByText(/^Use reference/)).toHaveCount(0)
  await page.goto(w.order!.docs.pi.path)
  await expect(
    page.locator('#content').getByText(`Use reference ${w.order!.docs.pi.number}`)
  ).toBeVisible()
  await ctx.close()
})

test('@b230 a payment advice is an unverified document and a task, never a payment', async ({
  browser,
}) => {
  const advice = join(dir, `${tag}-advice.pdf`)
  writeFileSync(advice, TINY_PDF)
  const payments = await db.supplierPayment.count()
  const invoices = await db.clientInvoice.count()
  const ctx = await browser.newContext({ userAgent: PERSON_UA })
  const page = await ctx.newPage()
  await page.goto(w.order!.docs.pi.path)
  const main = page.locator('#content')
  await main.getByRole('button', { name: 'Upload payment advice' }).click()
  await main.locator('input[type="file"]').setInputFiles(advice)
  await expect(main.getByText(`${tag}-advice.pdf`)).toBeVisible({ timeout: 30_000 })
  await main.getByRole('button', { name: 'Send payment advice' }).click()
  await expect(main.getByText(/^Thank you\. Indus will confirm/)).toBeVisible({ timeout: 30_000 })
  await ctx.close()
  const sub = await db.clientPortalSubmission.findFirstOrThrow({
    where: { shareLinkId: w.order!.docs.pi.linkId, kind: 'upload_payment_advice' },
  })
  const doc = await db.document.findUniqueOrThrow({ where: { id: sub.documentId! } })
  expect(doc).toMatchObject({ kind: 'payment_advice', direction: 'received', status: 'received' })
  expect(doc.extractedFields).toMatchObject({ unverified: true })
  expect(
    await db.task.count({ where: { subjectType: 'document', subjectId: doc.id, status: 'open' } })
  ).toBe(1)
  expect(
    await db.shareLinkEvent.count({
      where: { linkId: w.order!.docs.pi.linkId, kind: 'payment_advice_uploaded' },
    })
  ).toBe(1)
  expect(await db.supplierPayment.count()).toBe(payments)
  expect(await db.clientInvoice.count()).toBe(invoices)
})

test('@b230 the order status page: steps, the latest update, the shared documents; off means unavailable', async ({
  browser,
}) => {
  const ctx = await browser.newContext({ userAgent: PERSON_UA })
  const page = await ctx.newPage()
  const res = await page.goto(w.order!.status.path)
  expect(res?.status()).toBe(200)
  const main = page.locator('#content')
  await expect(
    main.getByRole('heading', { level: 1, name: `Your order ${w.order!.ref}` })
  ).toBeVisible()
  const steps = main.getByRole('list', { name: 'Order progress' }).getByRole('listitem')
  await expect(steps).toHaveCount(5)
  await expect(steps.nth(3)).toHaveAttribute('data-state', 'done')
  await expect(steps.nth(4)).toHaveAttribute('data-state', 'current')
  await expect(main.getByText(/^Latest · /)).toBeVisible()
  await expect(main.getByRole('list', { name: 'Documents' }).getByRole('link')).toHaveCount(4)
  expect(await domScan(page, w.forbidden)).toEqual([])
  // Sharing off: the link is withdrawn, the page says so.
  await db.shareLink.update({
    where: { id: w.order!.status.linkId },
    data: { status: 'withdrawn', withdrawnAt: new Date(), withdrawnReason: 'sharing turned off' },
  })
  await page.reload()
  await expect(main.getByRole('heading', { level: 1, name: 'No longer available' })).toBeVisible()
  await ctx.close()
})
