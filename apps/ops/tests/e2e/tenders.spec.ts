import { addWorkingDays, DEFAULT_COUNTRY_WEEKENDS, wallTime } from '@indus/ops-core'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S32-T01 · board 172, flag-and-plan: an open enquiry is marked as a tender from the record's facts; the
 * header switches to the tender kind with the five tender tabs first; the working-back plan lists its steps;
 * a supplier past reply-by fills the Delay card, and its one primary makes a call task with the phone number.
 */
const stamp = Date.now().toString().slice(-6)
const pad = (n: number) => String(n).padStart(2, '0')

test.describe('tenders · flag-and-plan', () => {
  const ref = `ENQ-2095-${stamp}1`
  const ids = { client: '', supplier: '', contact: '', enquiry: '', rfq: '' }

  test.beforeAll(async () => {
    ids.client = (
      await db.company.create({ data: { name: `Sample Buyer Co ${stamp}`, isClient: true } })
    ).id
    ids.supplier = (
      await db.company.create({
        data: { name: `Example Valve Co ${stamp}`, isSupplier: true, country: 'AE' },
      })
    ).id
    ids.contact = (
      await db.contact.create({
        data: {
          companyId: ids.supplier,
          name: 'A Contact',
          phone: '+971 4 000 0000',
          email: `e2e${stamp}@supplier.example.test`,
        },
      })
    ).id
    ids.enquiry = (
      await db.enquiry.create({
        data: {
          ref,
          title: 'Plant spares tender',
          clientId: ids.client,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'sourcing',
        },
      })
    ).id
    const group = await db.tradeGroup.create({
      data: { enquiryId: ids.enquiry, name: 'Seal kits' },
    })
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
    ids.rfq = (
      await db.supplierRfq.create({
        data: {
          ref: `IH-RFQ-9914-P${stamp}`,
          enquiryId: ids.enquiry,
          tradeGroupId: group.id,
          status: 'sent',
          replyBy: new Date(`${yesterday}T00:00:00Z`),
          recipients: {
            create: {
              supplierId: ids.supplier,
              contactId: ids.contact,
              status: 'sent',
              sentAt: new Date(Date.now() - 5 * 86_400_000),
            },
          },
        },
      })
    ).id
  })

  test.afterAll(async () => {
    await db.task.deleteMany({ where: { enquiryId: ids.enquiry } })
  })

  test('mark as tender, see the plan, make the call task', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto(`/enquiries/${ref}`)
    await page.getByRole('link', { name: /^Mark as tender/ }).click()
    const dialog = page.getByRole('dialog', { name: `Mark ${ref} as tender` })
    await expect(dialog.getByLabel('Tender reference')).toBeVisible()
    await dialog.getByLabel('Tender reference').fill(`TND/TEST/${stamp}`)
    const w = wallTime(new Date(), 'Asia/Dubai')
    const close = addWorkingDays(
      { year: w.year, month: w.month, day: w.day },
      8,
      'AE',
      [],
      DEFAULT_COUNTRY_WEEKENDS
    )
    await dialog
      .getByLabel(/Bid closing/)
      .fill(`${close.year}-${pad(close.month)}-${pad(close.day)}T12:00`)
    await dialog.getByLabel(/Bid validity/).fill('90')
    await dialog.getByRole('button', { name: 'Mark as tender' }).click()
    await expect(dialog).toHaveCount(0)
    await page.waitForURL(`**/enquiries/${ref}/tender/timeline`)

    const header = page.locator('[data-part="record-header"]')
    await expect(header.getByText('Tender', { exact: true })).toBeVisible()
    await expect(header.locator('[data-part="tender-countdown"]')).toContainText('Closes in')
    await expect(header.getByRole('heading', { level: 1 })).toHaveText(
      `Plant spares tender · TND/TEST/${stamp}`
    )
    const tabs = header.getByRole('navigation', { name: 'Tender sections' }).getByRole('link')
    await expect(tabs.nth(0)).toHaveText('Overview')
    await expect(tabs.nth(1)).toHaveText('Requirements')
    await expect(tabs.nth(2)).toHaveText('TQs')
    await expect(tabs.nth(3)).toHaveText('Approved makes')
    await expect(tabs.nth(4)).toHaveText('Bid pack')
    await expect(tabs.nth(5)).toHaveText(/Lines/)
    const milestones = header.locator('[data-part="tender-milestones"]')
    await expect(milestones.getByText('Bid closing')).toBeVisible()
    await expect(milestones.getByText(/90 days · to/)).toBeVisible()

    const main = page.locator('main#content')
    const plan = main.getByRole('region', { name: 'Working-back plan' })
    for (const step of [
      'Supplier RFQs out',
      'Supplier reply-by',
      'Compare and price',
      'Internal review',
      'Submission',
      'Bid closing',
    ])
      await expect(plan.getByText(step, { exact: true })).toBeVisible()
    await expect(plan.getByText('1 late')).toBeVisible()
    await expect(plan.getByText('Hard deadline')).toBeVisible()
    await expect(
      main.getByText('Submission is planned one working day before closing.', { exact: false })
    ).toBeVisible()

    const call = main.getByRole('button', { name: `Call Example Valve Co ${stamp}` })
    await expect(call).toBeVisible()
    await call.click()
    await expect
      .poll(
        async () =>
          (await db.task.findFirst({ where: { enquiryId: ids.enquiry, kind: 'call' } }))?.notes ??
          ''
      )
      .toContain('+971 4 000 0000')
  })
})
