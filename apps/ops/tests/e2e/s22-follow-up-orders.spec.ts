import AxeBuilder from '@axe-core/playwright'
import { opsDb as db, Prisma, PrismaClient } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S22 · Follow-up, PO check and closing. Board 67: the follow-up timeline and a counter-offer logged with its margin.
 * Board 69: a PO check decided and the order created, opening /orders/SO-…. Board 29: close as lost with the gap.
 * Orders: the list and the cockpit's tabs. Axe on each page.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

const stamp = Date.now().toString().slice(-6)
const made = {
  quotations: [] as string[],
  enquiries: [] as Array<{ id: string; stage: string }>,
  checks: [] as string[],
}
let followRef = ''
let poRef = ''
let lostRef = ''
let poCheckId = ''

async function sentQuotation(enquiryId: string, n: string, lines = false) {
  const q = await db.quotation.create({
    data: {
      enquiryId,
      number: `INDUS/Q3${stamp}${n}`,
      currency: 'USD',
      vatTreatment: 'export_zero_rated',
      status: 'sent',
      sentAt: new Date(),
      total: new Prisma.Decimal(142000),
      marginPct: new Prisma.Decimal('15.2'),
      landedTotalAed: new Prisma.Decimal('440700'),
      fxRateToAed: new Prisma.Decimal('3.6725'),
      ...(lines
        ? {
            lines: {
              create: [
                {
                  position: 1,
                  lineNo: 1,
                  description: 'Trim set 2 inch CL300',
                  qty: new Prisma.Decimal(8),
                  uom: 'EA',
                  rate: new Prisma.Decimal(3940),
                  costUnitAed: new Prisma.Decimal(12000),
                },
                {
                  position: 2,
                  lineNo: 2,
                  description: 'Trim set 4 inch CL600',
                  qty: new Prisma.Decimal(12),
                  uom: 'EA',
                  rate: new Prisma.Decimal(7880),
                  costUnitAed: new Prisma.Decimal(24000),
                },
              ],
            },
          }
        : {}),
    },
    select: { id: true },
  })
  made.quotations.push(q.id)
  return q.id
}

test.beforeAll(async () => {
  const quoted = await db.enquiry.findMany({
    where: { stage: 'quoted', clientId: { not: null } },
    select: { id: true, ref: true, stage: true, clientId: true },
    take: 20,
  })
  const free: typeof quoted = []
  for (const e of quoted) {
    const so = `SO-${e.ref.split('-').at(-1)}`
    if (!(await db.order.findUnique({ where: { ref: so } }))) free.push(e)
  }
  const [a, b, c] = free
  if (!a || !b || !c) throw new Error('S22 e2e needs three quoted enquiries with a client')
  made.enquiries.push(
    { id: a.id, stage: a.stage },
    { id: b.id, stage: b.stage },
    { id: c.id, stage: c.stage }
  )
  followRef = a.ref
  poRef = b.ref
  lostRef = c.ref
  await sentQuotation(a.id, '1')
  const qb = await sentQuotation(b.id, '2', true)
  await sentQuotation(c.id, '3')
  const doc = await db.document.create({
    data: {
      kind: 'client_po',
      direction: 'received',
      status: 'received',
      enquiryId: b.id,
      companyId: b.clientId,
      currentVersion: 1,
    },
    select: { id: true },
  })
  const check = await db.poCheck.create({
    data: {
      enquiryId: b.id,
      quotationId: qb,
      clientPoDocumentId: doc.id,
      clientPoNumber: `PO-E2E-${stamp}`,
      clientPoDate: new Date('2026-12-01T00:00:00Z'),
      extracted: {
        isPurchaseOrder: true,
        poNumber: `PO-E2E-${stamp}`,
        poDate: '2026-12-01',
        currency: 'USD',
        quotationRefs: [],
        lines: [
          {
            position: 1,
            clientPartNo: null,
            description: 'Trim set 2 inch CL300',
            qty: 8,
            uom: 'EA',
            rate: 3940,
          },
          {
            position: 2,
            clientPartNo: null,
            description: 'Trim set 4 inch CL600',
            qty: 10,
            uom: 'EA',
            rate: 7880,
          },
        ],
        terms: {
          payment: null,
          deliveryDate: null,
          incoterm: null,
          latePenalty: null,
          documents: null,
          inspection: null,
          warranty: null,
        },
        authoriser: null,
        dropped: [],
      },
    },
    select: { id: true },
  })
  poCheckId = check.id
  made.checks.push(check.id)
})

test.afterAll(async () => {
  // ops_app may not delete these: the database owner tidies up (local only).
  const su = new PrismaClient({
    datasourceUrl:
      process.env.OPS_E2E_SUPER_URL ?? 'postgresql://postgres:postgres@localhost:54329/ops_s04',
  })
  const orders = await db.order.findMany({
    where: { quotationId: { in: made.quotations } },
    select: { id: true },
  })
  const oids = orders.map((o) => o.id)
  await su.poCheckItem.deleteMany({ where: { poCheckId: { in: made.checks } } })
  await su.poCheck.updateMany({ where: { id: { in: made.checks } }, data: { orderId: null } })
  await su.document.updateMany({ where: { orderId: { in: oids } }, data: { orderId: null } })
  await su.orderLine.deleteMany({ where: { orderId: { in: oids } } })
  await su.order.deleteMany({ where: { id: { in: oids } } })
  await su.poCheck.deleteMany({ where: { id: { in: made.checks } } })
  await su.task.deleteMany({ where: { subjectId: { in: made.quotations } } })
  await su.followUpEntry.deleteMany({ where: { quotationId: { in: made.quotations } } })
  await su.quotationLine.deleteMany({ where: { quotationId: { in: made.quotations } } })
  await su.quotation.deleteMany({ where: { id: { in: made.quotations } } })
  await su.$disconnect()
  for (const e of made.enquiries)
    await db.enquiry.update({
      where: { id: e.id },
      data: {
        stage: e.stage as never,
        lostReason: null,
        lostWinningPrice: null,
        lostWinningCcy: null,
        closedAt: null,
      },
    })
})

const axe = async (page: import('@playwright/test').Page) => {
  const r = await new AxeBuilder({ page }).include('main').analyze()
  expect(r.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([])
}

test('@b67 follow-up: the timeline, and a counter-offer with its margin', async ({
  page,
  signedInAs,
}) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${followRef}/activity?view=follow-up`)
  await expect(page.getByRole('region', { name: 'Since the quotation was sent' })).toContainText(
    'Quotation sent'
  )
  await axe(page)
  await page
    .getByLabel('What the client said')
    .fill('Board meets next week; they ask for a better price.')
  await page.getByRole('radio', { name: /Counter-offer/ }).check()
  await page.getByLabel(/Target price/).fill('130000')
  await expect(page.getByText(/Margin at this price: /)).toBeVisible()
  await page.getByRole('button', { name: 'Save follow-up' }).click()
  await expect(page.locator('p[role=status]')).toContainText('Saved', { timeout: 30_000 })
  const q = await db.quotation.findFirstOrThrow({
    where: { number: `INDUS/Q3${stamp}1` },
    select: { clientStatus: true, targetPrice: true },
  })
  expect(q.clientStatus).toBe('counter_offer')
  expect(Number(q.targetPrice)).toBe(130000)
})

test('@b69 PO check: decide the difference and create the order', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${poRef}/quotation?po=${poCheckId}`)
  await expect(page.getByText('PO check · 1 difference')).toBeVisible()
  await axe(page)
  const create = page.getByRole('button', { name: `Create order ${poRef}` })
  await expect(create).toBeDisabled()
  await page.getByLabel('Resolution for line:2').selectOption('accept')
  await expect(create).toBeEnabled({ timeout: 30_000 })
  await create.click()
  const alert = page.getByRole('alert').filter({ hasText: /\w/ })
  const outcome = await Promise.race([
    page.waitForURL(/\/orders\/SO-\d+\/confirmation$/, { timeout: 90_000 }).then(() => 'opened'),
    alert.waitFor({ timeout: 90_000 }).then(async () => `refused: ${await alert.innerText()}`),
  ])
  expect(outcome).toBe('opened')
  // S24: the Confirmation tab is board 38 (the OA as it will print, the terms on the order).
  await expect(page.getByText('Terms on this order')).toBeVisible({ timeout: 30_000 })
  await axe(page)
})

test('orders: the list and the cockpit tabs', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  const so = `SO-${poRef.split('-').at(-1)}`
  await page.goto('/orders')
  await expect(page.getByRole('link', { name: so })).toBeVisible()
  await axe(page)
  await page.goto(`/orders/${so}/freight`)
  await expect(page.getByText('No freight yet')).toBeVisible()
})

test('@b29 close as lost with the gap to our quote', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${lostRef}/activity?close=lost`)
  const dialog = page.getByRole('dialog', { name: `Close ${lostRef} as lost` })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel(/Winning price/).fill('128500')
  await expect(dialog.getByText(/−9.5%/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Close as lost' }).click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })
  const e = await db.enquiry.findUniqueOrThrow({
    where: { ref: lostRef },
    select: { stage: true, lostReason: true },
  })
  expect(e).toEqual({ stage: 'lost', lostReason: 'price' })
})
