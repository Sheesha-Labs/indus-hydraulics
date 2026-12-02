import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'
import { PERSON_UA } from '../support/client-scan'
import type { QuotationWorldOut } from '../support/quotation-world'
import { runStep } from '../support/steps'

/**
 * S18-T07 · the online link in the quotation send (boards 106/157, 228): approving #20 with "View online link" on
 * makes the link in the approving transaction and puts its URL in the cover email; the link opens the issued
 * quotation in a private context; Undo withdraws it ("No longer available").
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

const tag = `s18l${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'e2e-s18')
let w: QuotationWorldOut

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(
    file,
    JSON.stringify({
      tag,
      ref: `ENQ-2104-${String(Date.now()).slice(-6)}`,
      priced: true,
      noStamp: true,
    })
  )
  w = runStep('quotation-world', file) as unknown as QuotationWorldOut
  runStep('quotation-sequence', 'on')
})

test.afterAll(async () => {
  runStep('quotation-sequence', 'off')
  await db.mailbox.updateMany({
    where: { address: `sales-${tag}@example.test`, role: 'client' },
    data: { role: 'personal' },
  })
})

test('@s18-send-link approval makes the link, the email carries it, it opens; Undo withdraws it', async ({
  page,
  browser,
  signedInAs,
}) => {
  const q0 = await db.quotation.findUniqueOrThrow({
    where: { id: w.quotationId! },
    select: { version: true },
  })
  const file = join(dir, `${tag}-card.json`)
  writeFileSync(
    file,
    JSON.stringify({
      actionKey: 'send_quotation',
      subjectType: 'quotation',
      subjectId: w.quotationId,
      enquiryId: w.enquiryId,
      trigger: 'quotation.send',
      origin: 'live',
      sourceVersion: `send:v${q0.version}:s18`,
    })
  )
  runStep('action', file)
  await signedInAs('owner')
  await page.goto(`/review/quotation/${w.ref}`)
  const main = page.locator('#content')
  await expect(main.getByText('Cover email · in the client’s thread')).toBeVisible({
    timeout: 60_000,
  })
  await expect(main.getByRole('switch', { name: 'View online link' })).toBeChecked()
  await expect(
    main.getByText('[online link, made when you approve]', { exact: false }).first()
  ).toBeVisible()
  await main.getByRole('button', { name: 'Approve' }).click()
  await expect
    .poll(
      async () => (await db.quotation.findUniqueOrThrow({ where: { id: w.quotationId! } })).number,
      { timeout: 60_000 }
    )
    .toMatch(/^INDUS\/Q\d+$/)
  const q = await db.quotation.findUniqueOrThrow({
    where: { id: w.quotationId! },
    select: { documentId: true },
  })
  const link = await db.shareLink.findFirstOrThrow({
    where: { documentId: q.documentId!, status: 'active' },
  })
  const out = await db.outboundEmail.findFirstOrThrow({
    where: { subjectId: w.quotationId!, kind: 'quotation', status: { in: ['scheduled', 'held'] } },
    orderBy: { createdAt: 'desc' },
    select: { bodyText: true },
  })
  const url = /https?:\/\/\S+\/q\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.exec(out.bodyText ?? '')?.[0]
  expect(url).toBeTruthy()
  expect(out.bodyText).not.toContain('[online link')

  const client = await browser.newContext({ userAgent: PERSON_UA })
  const cp = await client.newPage()
  await cp.goto(new URL(url!).pathname)
  await expect(cp.locator('#content h1')).toHaveText(/^Quotation INDUS\/Q\d+$/, { timeout: 30_000 })

  await main.getByRole('button', { name: 'Undo' }).first().click()
  await expect
    .poll(async () => (await db.shareLink.findUniqueOrThrow({ where: { id: link.id } })).status, {
      timeout: 30_000,
    })
    .toBe('withdrawn')
  expect((await db.shareLink.findUniqueOrThrow({ where: { id: link.id } })).withdrawnReason).toBe(
    'quotation undone'
  )
  await cp.goto(new URL(url!).pathname)
  await expect(cp.locator('#content h1')).toHaveText('No longer available')
  await client.close()
})
