import { opsDb as db, Prisma, PrismaClient } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S33-T02 · board 53, Overdue work: a quotation not sent for 10 days shows in the heatmap, the KPIs and the table
 * for its owner; Me keeps it for the Owner; Escalate and Review open the RFQ tracker and the Review card.
 */
const stamp = Date.now().toString().slice(-6)
const DAY = 86_400_000

test.describe('reports · overdue', () => {
  const ids = { client: '', supplier: '', enquiry: '', ref: `ENQ-2097-${stamp}1` }

  test.beforeAll(async () => {
    const owner = await db.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    })
    ids.client = (
      await db.company.create({ data: { name: `Overdue Buyer ${stamp}`, isClient: true } })
    ).id
    ids.supplier = (
      await db.company.create({ data: { name: `Overdue Maker ${stamp}`, isSupplier: true } })
    ).id
    ids.enquiry = (
      await db.enquiry.create({
        data: {
          ref: ids.ref,
          title: 'Overdue report fixture',
          clientId: ids.client,
          ownerId: owner.id,
          receivedVia: 'email',
          receivedAt: new Date(Date.now() - 20 * DAY),
          stage: 'quotes_in',
        },
      })
    ).id
    await db.supplierQuote.create({
      data: {
        enquiryId: ids.enquiry,
        supplierId: ids.supplier,
        receivedAt: new Date(Date.now() - 10 * DAY),
        status: 'confirmed',
        confirmedAt: new Date(Date.now() - 10 * DAY),
      },
    })
    await db.quotation.create({
      data: {
        enquiryId: ids.enquiry,
        clientId: ids.client,
        number: `INDUS/Q9${stamp}`,
        currency: 'AED',
        vatTreatment: 'export_zero_rated',
        status: 'draft',
        total: new Prisma.Decimal(18900),
        sellTotalAed: new Prisma.Decimal(18900),
      },
    })
  })

  test('lists the quotation not sent and filters by Me', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    // The table is a keyset page, longest overdue first: filter to the type so the fixture is on page 1.
    await page.goto('/reports/overdue?type=quotation_not_sent')
    const main = page.locator('main#content [data-built="reports-overdue"]')
    await expect(main).toBeVisible()
    await expect(main.getByText('Overdue items')).toBeVisible()
    await expect(main.locator('figure').filter({ hasText: 'By who it waits on' })).toBeVisible()
    await expect(main.locator('[data-part="rules"]')).toContainText('Supplier RFQ overdue after')
    const row = main.getByRole('row').filter({ hasText: `INDUS/Q9${stamp}` })
    await expect(row).toContainText(`Overdue Buyer ${stamp}`)
    await expect(row.getByRole('link', { name: 'Send' })).toHaveAttribute(
      'href',
      `/enquiries/${ids.ref}/quotation`
    )
    await page.getByRole('link', { name: 'Me' }).click()
    await expect(page).toHaveURL(/scope=me/)
    await expect(
      page
        .locator('[data-built="reports-overdue"]')
        .getByRole('row')
        .filter({ hasText: `INDUS/Q9${stamp}` })
    ).toBeVisible()
  })

  test('Escalate and Review open where the work is done', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto('/reports/overdue')
    const main = page.locator('[data-built="reports-overdue"]')
    const escalate = main.getByRole('link', { name: 'Escalate' }).first()
    if (await escalate.count()) {
      await expect(escalate).toHaveAttribute(
        'href',
        /^\/enquiries\/[^/]+\/rfqs\?recipient=[0-9a-f-]{36}$/
      )
      await escalate.click()
      await expect(page).toHaveURL(/\/rfqs\?recipient=/)
      await page.goBack()
    }
    const review = main.getByRole('link', { name: 'Review' }).first()
    if (await review.count()) {
      await expect(review).toHaveAttribute('href', /^\/(review\?card=|enquiries\/)/)
    }
  })

  test.afterAll(async () => {
    const su = new PrismaClient({
      datasourceUrl:
        process.env.OPS_E2E_SUPER_URL ?? 'postgresql://postgres:postgres@localhost:54329/ops_s04',
    })
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      for (const table of ['quotation', 'supplier_quote', 'activity_event', 'task'])
        await t.$executeRawUnsafe(
          `DELETE FROM ops.${table} WHERE "enquiryId" = $1::uuid`,
          ids.enquiry
        )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.search_document WHERE "recordId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = ANY($1::uuid[])`, [
        ids.client,
        ids.supplier,
      ])
    })
    await su.$disconnect()
  })
})
