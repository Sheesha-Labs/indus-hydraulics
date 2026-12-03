import AxeBuilder from '@axe-core/playwright'
import { opsDb as db, Prisma, PrismaClient } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S23 · Revisions, partials and price holds. Board 160: the quotations list. Board 24: record a client revision,
 * see its impact and apply it once. Board 159: a revision page. Board 170: lines to follow on the Overview. Board 65:
 * supplier prices that lapse before ours. Axe on each page.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

const stamp = Date.now().toString().slice(-6)
const ref = { rev: `ENQ-2099-8${stamp}`, follow: `ENQ-2099-9${stamp}` }
const made: string[] = []

async function enquiry(r: string, lines: Array<{ no: number; status: 'quoted' | 'to_follow' }>) {
  const client = await db.company.findFirstOrThrow({
    where: { isClient: true },
    select: { id: true },
  })
  const e = await db.enquiry.create({
    data: {
      ref: r,
      title: 'S23 e2e fixture',
      clientId: client.id,
      receivedVia: 'email',
      receivedAt: new Date(),
      stage: 'quoted',
      lines: {
        create: lines.map((l) => ({
          no: l.no,
          description: `Trim set ${l.no}`,
          qty: new Prisma.Decimal(10),
          uom: 'EA',
          status: l.status,
        })),
      },
    },
    select: { id: true, clientId: true, lines: { orderBy: { no: 'asc' }, select: { id: true } } },
  })
  made.push(e.id)
  return e
}

test.beforeAll(async () => {
  const a = await enquiry(ref.rev, [
    { no: 1, status: 'quoted' },
    { no: 2, status: 'quoted' },
    { no: 3, status: 'quoted' },
  ])
  await db.quotation.create({
    data: {
      enquiryId: a.id,
      clientId: a.clientId,
      baseNumber: Number(`4${stamp}`),
      number: `INDUS/Q4${stamp}`,
      currency: 'USD',
      vatTreatment: 'export_zero_rated',
      status: 'sent',
      sentAt: new Date(),
      total: new Prisma.Decimal(30000),
      clientStatus: 'evaluating',
      lines: {
        create: a.lines.map((l, i) => ({
          enquiryLineId: l.id,
          position: i + 1,
          lineNo: i + 1,
          description: `Trim set ${i + 1}`,
          qty: new Prisma.Decimal(10),
          uom: 'EA',
          rate: new Prisma.Decimal(1000),
          status: 'priced' as const,
        })),
      },
    },
  })
  const b = await enquiry(ref.follow, [
    { no: 1, status: 'quoted' },
    { no: 2, status: 'to_follow' },
  ])
  await db.enquiryLine.update({
    where: { id: b.lines[1]!.id },
    data: { giveUpAt: new Date(Date.now() + 9 * 86_400_000) },
  })
  await db.quotation.create({
    data: {
      enquiryId: b.id,
      clientId: b.clientId,
      baseNumber: Number(`5${stamp}`),
      number: `INDUS/Q5${stamp}`,
      currency: 'USD',
      vatTreatment: 'export_zero_rated',
      status: 'sent',
      sentAt: new Date(),
      total: new Prisma.Decimal(10000),
      lines: {
        create: [
          {
            enquiryLineId: b.lines[0]!.id,
            position: 1,
            lineNo: 1,
            description: 'Trim set 1',
            qty: new Prisma.Decimal(10),
            uom: 'EA',
            rate: new Prisma.Decimal(1000),
            status: 'priced',
          },
          {
            enquiryLineId: b.lines[1]!.id,
            position: 2,
            lineNo: 2,
            description: 'Trim set 2',
            qty: new Prisma.Decimal(10),
            uom: 'EA',
            status: 'price_to_follow',
          },
        ],
      },
    },
  })
})

test.afterAll(async () => {
  // ops_app may not delete these rows: the database owner tidies up (local only).
  const su = new PrismaClient({
    datasourceUrl:
      process.env.OPS_E2E_SUPER_URL ?? 'postgresql://postgres:postgres@localhost:54329/ops_s04',
  })
  await su.$transaction(async (t) => {
    await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
    for (const id of made)
      for (const sql of [
        `DELETE FROM ops.quotation_line WHERE "quotationId" IN (SELECT id FROM ops.quotation WHERE "enquiryId" = $1::uuid)`,
        `UPDATE ops.quotation SET "supersedesId" = NULL WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.quotation WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry_revision WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry_line WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        `DELETE FROM ops.enquiry WHERE id = $1::uuid`,
      ])
        await t.$executeRawUnsafe(sql, id)
  })
  await su.$disconnect()
})

const axe = async (page: import('@playwright/test').Page) => {
  const r = await new AxeBuilder({ page }).include('main').analyze()
  expect(r.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([])
}

test('@b160 quotations list: views, summary and a row', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto('/quotations')
  await expect(page.getByText(/^Awaiting decision USD/)).toBeVisible()
  await expect(page.getByRole('link', { name: `INDUS/Q4${stamp}` })).toBeVisible()
  await axe(page)
  await page.goto('/quotations?view=won')
  await expect(page.getByRole('link', { name: `INDUS/Q4${stamp}` })).toHaveCount(0)
  await page.goto(`/quotations/Q4${stamp}`)
  await page.waitForURL(new RegExp(`/enquiries/${ref.rev}/quotation$`))
})

test('@b24 client revision: record, see the impact, apply once', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${ref.rev}/quotation?revision=new`)
  await page.getByLabel('Revised quantity, line 1').fill('16')
  await page.getByLabel('Remove line 3').check()
  await axe(page)
  await page.getByRole('button', { name: 'Show impact' }).click()
  await page.waitForURL(new RegExp(`/enquiries/${ref.rev}/quotation\\?revision=R2$`), {
    timeout: 60_000,
  })
  await expect(page.getByText('Client revision R2 · 2 changes')).toBeVisible()
  await axe(page)
  await page.getByRole('button', { name: 'Apply revision' }).click()
  await expect(page.getByText(/^Applied /)).toBeVisible({ timeout: 60_000 })
  const lines = await db.enquiryLine.findMany({
    where: { enquiry: { ref: ref.rev } },
    orderBy: { no: 'asc' },
    select: { qty: true, status: true },
  })
  expect(lines.map((l) => [Number(l.qty), l.status])).toEqual([
    [16, 'sourcing'],
    [10, 'quoted'],
    [10, 'cancelled'],
  ])
})

test('@b159 revision page: R1 of the quotation', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${ref.rev}/quotation/R1`)
  await expect(page.getByText('The first issue')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Revisions' })).toBeVisible()
  await axe(page)
})

test('@b170 lines to follow on the Overview', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto(`/enquiries/${ref.follow}`)
  const panel = page.getByRole('region', { name: 'Lines to follow' })
  await expect(panel).toContainText('1 of 2 quoted · 1 to follow')
  await expect(panel).toContainText(/Day \d+ of \d+/)
  await axe(page)
})
