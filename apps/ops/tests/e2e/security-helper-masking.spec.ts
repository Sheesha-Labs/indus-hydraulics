import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { opsDb as db, Prisma } from '@indus/ops-db'
import { DEMO_EMAILS, expect, test } from '../signed-in'
import type { QuotationWorldOut } from '../support/quotation-world'
import { runStep } from '../support/steps'

/**
 * S37-T01 · security: Helper masking. A priced quotation (neutral fixtures) gets sentinel values: every line's
 * margin 37.77 % and a supplier bank account whose IBAN ends 7319. A Helper without canSeeMargins visits the
 * console routes that touch them, the search, Today and the reports, and no sentinel may appear in any HTML, RSC
 * flight or server-action response (captured from the network, not only the screen). With canSeeMargins on the
 * margin appears (so the negative is meaningful); the IBAN's last four stay the Owner's.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(300_000)

const tag = `s37m${Date.now().toString(36)}`
const dir = join(process.cwd(), 'test-results', 'e2e-s37')
const MARGIN = /37[.,]77|37[.,]8\s?%/
const IBAN = /7319/
let w: QuotationWorldOut
let helperId = ''
let helperFlag = false
let bankId = ''

test.beforeAll(async () => {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${tag}-world.json`)
  writeFileSync(
    file,
    JSON.stringify({ tag, ref: `ENQ-2105-${String(Date.now()).slice(-6)}`, priced: true })
  )
  w = runStep('quotation-world', file) as unknown as QuotationWorldOut
  await db.quotationLine.updateMany({
    where: { quotationId: w.quotationId! },
    data: { marginPct: new Prisma.Decimal('37.77'), marginManual: true },
  })
  const bank = await db.supplierBankAccount.create({
    data: {
      supplierId: w.supplierIds[0]!,
      bankName: 'TEST BANK',
      accountName: 'Example Valve Co',
      currency: 'AED',
      ibanEnc: Buffer.from('sealed'),
      ibanLast4: '7319',
      status: 'verified',
      verifiedAt: new Date(),
    },
    select: { id: true },
  })
  bankId = bank.id
  const helper = await db.user.findFirstOrThrow({ where: { email: DEMO_EMAILS.helper } })
  helperId = helper.id
  helperFlag = helper.canSeeMargins
})

test.afterAll(async () => {
  await db.user.update({ where: { id: helperId }, data: { canSeeMargins: helperFlag } })
  if (bankId) await db.supplierBankAccount.delete({ where: { id: bankId } })
  await db.enquiry.update({ where: { id: w.enquiryId }, data: { closedAt: new Date() } })
})

function routes(): string[] {
  const ref = w.ref
  return [
    '/today',
    '/enquiries',
    `/enquiries/${ref}`,
    `/enquiries/${ref}/compare`,
    `/enquiries/${ref}/pricing`,
    `/enquiries/${ref}/quotation`,
    `/enquiries/${ref}/suppliers`,
    '/quotations',
    `/suppliers/${w.supplierIds[0]}`,
    `/search?q=${encodeURIComponent(ref)}`,
    '/reports',
    '/reports/pipeline',
    '/reports/winloss',
    '/review',
  ]
}

/** Every same-origin response body the page receives while it visits the routes (HTML, RSC flight, actions). */
async function collect(page: Page): Promise<Array<{ url: string; body: string }>> {
  const seen: Array<Promise<{ url: string; body: string } | null>> = []
  page.on('response', (res) => {
    const url = res.url()
    if (!url.startsWith(new URL(page.url() || 'http://x').origin) && !url.includes('localhost'))
      return
    if (/\/_next\/static\//.test(url)) return
    seen.push(
      res
        .text()
        .then((body) => ({ url, body }))
        .catch(() => null)
    )
  })
  for (const path of routes()) {
    await page.goto(path)
    await page.waitForLoadState('networkidle').catch(() => undefined)
  }
  // The command bar searches through a read action: its response is part of what the Helper receives.
  await page.goto('/today')
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K')
  await page.keyboard.type(w.ref)
  await page.waitForTimeout(1500)
  return (await Promise.all(seen)).filter((x): x is { url: string; body: string } => x !== null)
}

test('@security Helper without canSeeMargins receives no margin and no IBAN digits', async ({
  page,
  signedInAs,
}) => {
  await db.user.update({ where: { id: helperId }, data: { canSeeMargins: false } })
  await signedInAs('helper')
  const bodies = await collect(page)
  expect(bodies.length).toBeGreaterThan(routes().length)
  const leaks = bodies
    .filter((b) => MARGIN.test(b.body) || IBAN.test(b.body))
    .map(
      (b) => `${b.url} ${MARGIN.test(b.body) ? 'margin' : ''} ${IBAN.test(b.body) ? 'iban' : ''}`
    )
  expect(leaks).toEqual([])
})

test('@security Helper with canSeeMargins sees the margin; the IBAN stays masked', async ({
  page,
  signedInAs,
}) => {
  await db.user.update({ where: { id: helperId }, data: { canSeeMargins: true } })
  await signedInAs('helper')
  const bodies = await collect(page)
  expect(bodies.some((b) => MARGIN.test(b.body))).toBe(true)
  expect(bodies.filter((b) => IBAN.test(b.body)).map((b) => b.url)).toEqual([])
})

test('@security the Owner sees both (the sentinels are real)', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/suppliers/${w.supplierIds[0]}`)
  await expect(page.locator('main')).toContainText('7319')
})
