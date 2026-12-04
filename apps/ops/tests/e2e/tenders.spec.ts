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

/**
 * S32-T02 · board 173, requirements: the rows with evidence, source and status; the summary line; the source link
 * opens the Why? drawer on the quote; N/A asks why; a company document that lapses during the bid validity asks
 * for its renewal notice. The extraction itself is the action's (tested with the model mocked); rows are seeded.
 */
test.describe('tenders · requirements', () => {
  const ref = `ENQ-2095-${stamp}2`
  const ids = { buyer: '', enquiry: '', tender: '', file: '', iso: '' }

  test.beforeAll(async () => {
    ids.buyer = (
      await db.company.create({ data: { name: `Sample Buyer Co ${stamp}R`, isClient: true } })
    ).id
    ids.enquiry = (
      await db.enquiry.create({
        data: {
          ref,
          title: 'Rig spares tender',
          clientId: ids.buyer,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'sourcing',
          isTender: true,
        },
      })
    ).id
    const closing = new Date(Date.now() + 10 * 86_400_000)
    ids.tender = (
      await db.tender.create({
        data: {
          enquiryId: ids.enquiry,
          tenderRef: `TND/TEST/${stamp}R`,
          buyerCompanyId: ids.buyer,
          closingAt: closing,
          bidValidityDays: 90,
        },
      })
    ).id
    ids.file = (
      await db.storedFile.create({
        data: {
          bucket: 'ops-uploads',
          path: `tender/${ids.enquiry}/e2e-${stamp}.pdf`,
          filename: 'Tender.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 10,
          sha256: stamp.padEnd(64, '1'),
          source: 'upload',
        },
      })
    ).id
    const doc = await db.document.create({
      data: {
        kind: 'tender_document',
        direction: 'received',
        status: 'received',
        enquiryId: ids.enquiry,
        versions: { create: { version: 1, fileId: ids.file, createdByKind: 'user' } },
      },
    })
    const span = await db.sourceSpan.create({
      data: {
        sourceKind: 'pdf',
        sourceId: ids.file,
        page: 4,
        quote: 'Bids shall remain valid for 90 days',
        resolved: 'exact',
      },
    })
    const rows = [
      ['commercial', 'Bid validity 90 days', 'bid_pack', 'ready', span.id, 4],
      ['technical', 'API 6A PSL 2 for wellhead parts', 'supplier_certificates', 'missing', null, 2],
      ['form', 'Form F-7 · Local content', 'signed_by_owner', 'missing', null, 6],
    ] as const
    for (const [i, [category, text, evidenceKind, status, sourceSpanId, page]] of rows.entries())
      await db.tenderRequirement.create({
        data: {
          tenderId: ids.tender,
          category,
          text,
          evidenceKind,
          status,
          sourceDocumentId: doc.id,
          sourcePage: page,
          sourceSpanId,
          position: i + 1,
        },
      })
    ids.iso = (
      await db.complianceDocument.create({
        data: {
          kind: 'iso_certificate',
          title: `ISO 9001 certificate ${stamp}`,
          expiresAt: new Date(Date.now() + 15 * 86_400_000),
        },
      })
    ).id
  })

  test.afterAll(async () => {
    await db.complianceDocument.update({ where: { id: ids.iso }, data: { archivedAt: new Date() } })
  })

  test('rows, source in Why?, N/A asks why, renewal notice offered', async ({
    page,
    signedInAs,
  }) => {
    await signedInAs('owner')
    await page.goto(`/enquiries/${ref}/tender/requirements`)
    const main = page.locator('main#content')
    await expect(main.locator('[data-built="tender-requirements"]')).toBeVisible()
    const table = main.getByRole('region', { name: 'Tender requirements' })
    await expect(table.getByText('Commercial · Bid validity 90 days')).toBeVisible()
    await expect(table.getByText('Technical · API 6A PSL 2 for wellhead parts')).toBeVisible()
    await expect(main.getByText('3 requirements · 1 ready · 2 missing')).toBeVisible()
    await expect(
      main
        .getByRole('region', { name: 'Document decision' })
        .getByText(/valid at closing but lapses during the 90-day validity/)
    ).toBeVisible()
    await expect(main.getByRole('button', { name: 'Attach renewal notice' })).toBeVisible()

    await table.getByRole('link', { name: /Tender p\.4/ }).click()
    await expect(
      page.getByRole('dialog', { name: /Read as “Bids shall remain valid for 90 days”/ })
    ).toBeVisible()
    await page.keyboard.press('Escape')

    await table.getByLabel('Status: Form F-7 · Local content').selectOption('not_applicable')
    await table.getByLabel('Why it does not apply').fill('Not asked of traders')
    await table.getByRole('button', { name: 'Save' }).click()
    await expect(
      main.getByText('3 requirements · 1 ready · 1 missing · 1 not applicable')
    ).toBeVisible()
  })
})

/**
 * S32-T03 · board 174, queries: the TQ log, the buyer's format card, Copy text (clipboard, recorded), Mark posted,
 * and the answer with a spec change. The buyer text is seeded (the draft action is tested with the model mocked).
 */
test.describe('tenders · queries', () => {
  const ref = `ENQ-2095-${stamp}3`
  const ids = { buyer: '', enquiry: '', tender: '', line: '' }

  test.beforeAll(async () => {
    ids.buyer = (
      await db.company.create({ data: { name: `Sample Buyer Co ${stamp}Q`, isClient: true } })
    ).id
    ids.enquiry = (
      await db.enquiry.create({
        data: {
          ref,
          title: 'Rig spares tender',
          clientId: ids.buyer,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'sourcing',
          isTender: true,
          lines: { create: { no: 10, description: 'Shale shaker screen API 140', qty: '40' } },
        },
      })
    ).id
    ids.line = (await db.enquiryLine.findFirstOrThrow({ where: { enquiryId: ids.enquiry } })).id
    ids.tender = (
      await db.tender.create({
        data: {
          enquiryId: ids.enquiry,
          tenderRef: `TND/TEST/${stamp}Q`,
          buyerCompanyId: ids.buyer,
          closingAt: new Date(Date.now() + 9 * 86_400_000),
          tqDeadline: new Date(Date.now() + 3 * 86_400_000),
        },
      })
    ).id
    await db.tenderQuery.create({
      data: {
        tenderId: ids.tender,
        ref: 'TQ-01',
        origin: 'ours',
        lineId: ids.line,
        question: 'Is API 120 acceptable in place of API 140?',
        buyerFormatText: `Ref TND/TEST/${stamp}Q, item 10: API 140 screens are discontinued. Please confirm whether API 120 is acceptable.`,
        status: 'draft',
      },
    })
  })

  test('copy, mark posted, record the answer', async ({ page, signedInAs }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await signedInAs('owner')
    await page.goto(`/enquiries/${ref}/tender/queries`)
    const main = page.locator('main#content')
    await expect(main.locator('[data-built="tender-queries"]')).toBeVisible()
    const log = main.getByRole('region', { name: 'Technical queries' })
    await expect(
      log.getByText('Line 10 · Is API 120 acceptable in place of API 140?')
    ).toBeVisible()
    await expect(main.getByRole('heading', { name: 'TQ-01 · Buyer’s format' })).toBeVisible()
    await main.getByRole('button', { name: 'Copy text' }).click()
    await expect
      .poll(
        async () =>
          (await db.tenderQuery.findFirstOrThrow({ where: { tenderId: ids.tender } })).copiedAt
      )
      .not.toBeNull()
    await main.getByRole('button', { name: 'Mark posted' }).click()
    await expect(log.getByText('Pending')).toBeVisible()

    await main.getByRole('button', { name: 'Record answer' }).click()
    const dialog = page.getByRole('dialog', { name: 'Answer to TQ-01' })
    await dialog.getByLabel('The buyer’s answer').fill('API 120 accepted')
    await dialog.getByLabel('What it changes').selectOption('spec')
    await dialog.getByLabel('New spec').fill('API 120 accepted (TQ-01)')
    await dialog.getByRole('button', { name: 'Save answer' }).click()
    await expect(dialog).toHaveCount(0)
    await expect
      .poll(
        async () =>
          (await db.tenderQuery.findFirstOrThrow({ where: { tenderId: ids.tender } })).status
      )
      .toBe('answered')
    await expect(log.getByText('Spec updated')).toBeVisible()
  })
})
