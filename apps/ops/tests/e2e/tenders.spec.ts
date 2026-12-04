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

/**
 * S32-T04 · board 175, vendors: the check rows (listed, not on list, excluded automatically with its coverage) and
 * the decision on the not-listed offer: a deviation with its justification.
 */
test.describe('tenders · vendors', () => {
  const ref = `ENQ-2095-${stamp}4`
  const ids = { buyer: '', s1: '', s2: '', enquiry: '', tender: '', l1: '', l4: '' }

  test.beforeAll(async () => {
    ids.buyer = (
      await db.company.create({ data: { name: `Sample Buyer Co ${stamp}V`, isClient: true } })
    ).id
    ids.s1 = (
      await db.company.create({ data: { name: `Example Valve Co ${stamp}`, isSupplier: true } })
    ).id
    ids.s2 = (
      await db.company.create({ data: { name: `Sample Supplier GmbH ${stamp}`, isSupplier: true } })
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
          lines: {
            create: [
              { no: 1, description: 'Ball bearing 6316 C3', qty: '40' },
              { no: 4, description: 'Limit switch, roller lever', qty: '6' },
            ],
          },
        },
      })
    ).id
    const lines = await db.enquiryLine.findMany({
      where: { enquiryId: ids.enquiry },
      orderBy: { no: 'asc' },
    })
    ids.l1 = lines[0]!.id
    ids.l4 = lines[1]!.id
    ids.tender = (
      await db.tender.create({
        data: {
          enquiryId: ids.enquiry,
          tenderRef: `TND/TEST/${stamp}V`,
          buyerCompanyId: ids.buyer,
          closingAt: new Date(Date.now() + 9 * 86_400_000),
        },
      })
    ).id
    for (const [commodity, make] of [
      ['bearings', 'Alpha Bearing Works'],
      ['bearings', 'Brightline'],
      ['limit switches', 'Delta Controls'],
    ] as const)
      await db.approvedMake.create({
        data: {
          buyerId: ids.buyer,
          tenderId: ids.tender,
          commodity,
          make,
          lastTenderRef: `TND/TEST/${stamp}V`,
        },
      })
    const quote = async (supplierId: string, rows: Array<[string, string]>) => {
      const q = await db.supplierQuote.create({
        data: { enquiryId: ids.enquiry, supplierId, receivedAt: new Date(), status: 'confirmed' },
      })
      const out: string[] = []
      for (const [lineId, make] of rows)
        out.push(
          (
            await db.supplierQuoteLine.create({
              data: { quoteId: q.id, enquiryLineId: lineId, offeredMake: make },
            })
          ).id
        )
      return out
    }
    const [cobalt, unbranded] = await quote(ids.s1, [
      [ids.l1, 'Cobalt Precision'],
      [ids.l4, 'Unbranded'],
    ])
    const [delta] = await quote(ids.s2, [[ids.l4, 'Delta Controls']])
    const listed = await db.approvedMakeCheck.create({
      data: {
        tenderId: ids.tender,
        lineId: ids.l4,
        supplierQuoteLineId: delta!,
        supplierId: ids.s2,
        commodity: 'limit switches',
        offeredMake: 'Delta Controls',
        result: 'listed',
      },
    })
    await db.approvedMakeCheck.create({
      data: {
        tenderId: ids.tender,
        lineId: ids.l4,
        supplierQuoteLineId: unbranded!,
        supplierId: ids.s1,
        commodity: 'limit switches',
        offeredMake: 'Unbranded',
        result: 'excluded',
        coveredByCheckId: listed.id,
      },
    })
    await db.approvedMakeCheck.create({
      data: {
        tenderId: ids.tender,
        lineId: ids.l1,
        supplierQuoteLineId: cobalt!,
        supplierId: ids.s1,
        commodity: 'bearings',
        offeredMake: 'Cobalt Precision',
        result: 'not_listed',
      },
    })
  })

  test('results, coverage and a deviation', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto(`/enquiries/${ref}/tender/vendors`)
    const main = page.locator('main#content')
    await expect(main.locator('[data-built="tender-vendors"]')).toBeVisible()
    const grid = main.getByRole('region', { name: 'Approved-make check' })
    await expect(grid.getByText('Not on list')).toBeVisible()
    await expect(grid.getByText('Listed', { exact: true })).toBeVisible()
    await expect(
      main.getByText(/Excluded automatically: the listed Delta Controls offer/)
    ).toBeVisible()
    await expect(main.getByRole('heading', { name: 'Line 1 · Cobalt Precision' })).toBeVisible()
    await main.getByText('Offer as alternative with a deviation').click()
    await main
      .getByLabel('Why the alternative is acceptable')
      .fill('Same dimensions and load rating')
    await main.getByRole('button', { name: 'Record decision' }).click()
    await expect(grid.getByText('Alternative')).toBeVisible()
    await expect
      .poll(
        async () =>
          (await db.deviation.findFirst({ where: { enquiryLineId: ids.l1 } }))?.status ?? null
      )
      .toBe('accepted')
  })
})

/**
 * S32-T05 · board 176, bid-pack: the derived items, the download buttons waiting for a build, the submission record
 * (Owner) and the next state. The build job itself is tested on the database (bid-pack.db.test.ts).
 */
test.describe('tenders · bid-pack', () => {
  const ref = `ENQ-2095-${stamp}5`
  const ids = { buyer: '', enquiry: '', tender: '' }

  test.beforeAll(async () => {
    ids.buyer = (
      await db.company.create({ data: { name: `Sample Buyer Co ${stamp}B`, isClient: true } })
    ).id
    ids.enquiry = (
      await db.enquiry.create({
        data: {
          ref,
          title: 'Rig spares tender',
          clientId: ids.buyer,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'pricing',
          isTender: true,
        },
      })
    ).id
    ids.tender = (
      await db.tender.create({
        data: {
          enquiryId: ids.enquiry,
          tenderRef: `TND/TEST/${stamp}B`,
          buyerCompanyId: ids.buyer,
          closingAt: new Date(Date.now() + 9 * 86_400_000),
          awardExpectedAt: new Date(Date.now() + 60 * 86_400_000),
        },
      })
    ).id
    await db.tenderRequirement.create({
      data: {
        tenderId: ids.tender,
        category: 'form',
        text: 'Form F-3 · Bidder declaration',
        evidenceKind: 'signed_by_owner',
        status: 'missing',
        position: 1,
      },
    })
  })

  test('items, submission record and the next state', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto(`/enquiries/${ref}/tender/bid`)
    const main = page.locator('main#content')
    await expect(main.locator('[data-built="tender-bid"]')).toBeVisible()
    const items = main.getByRole('region', { name: 'Bid pack' })
    await expect(items.getByText('Compliance statement', { exact: true })).toBeVisible()
    await expect(items.getByText('Form F-3 · Bidder declaration')).toBeVisible()
    await expect(main.getByRole('button', { name: 'Download merged PDF' })).toBeDisabled()
    await expect(main.getByRole('button', { name: 'Build pack' })).toBeVisible()
    await expect(main.getByText(/no chasing before the award date \(expected/)).toBeVisible()

    const rail = main.getByRole('region', { name: 'Submission record' })
    await rail.getByLabel('Submitted at').fill('2026-12-03T10:42')
    await rail.getByLabel('Receipt reference').fill('RCPT-E2E')
    await rail.getByRole('button', { name: 'Record submission' }).click()
    await expect(rail.getByText('RCPT-E2E')).toBeVisible()
    await expect(rail.getByText('Portal · posted by hand')).toBeVisible()
    await expect
      .poll(async () => (await db.tender.findUniqueOrThrow({ where: { id: ids.tender } })).status)
      .toBe('submitted')
    await main.getByRole('button', { name: 'Under evaluation' }).click()
    await expect
      .poll(async () => (await db.tender.findUniqueOrThrow({ where: { id: ids.tender } })).status)
      .toBe('under_evaluation')
  })
})

/** S32-T06 · board 177, states: an addendum moving closing shows the info banner with the new plan. */
test.describe('tenders · states', () => {
  const ref = `ENQ-2095-${stamp}6`
  const ids = { buyer: '', enquiry: '' }

  test.beforeAll(async () => {
    ids.buyer = (
      await db.company.create({ data: { name: `Sample Buyer Co ${stamp}S`, isClient: true } })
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
    await db.tender.create({
      data: {
        enquiryId: ids.enquiry,
        tenderRef: `TND/TEST/${stamp}S`,
        buyerCompanyId: ids.buyer,
        closingAt: new Date(Date.now() + 9 * 86_400_000),
      },
    })
  })

  test('record an addendum moving closing; see the banner', async ({ page, signedInAs }) => {
    await signedInAs('owner')
    await page.goto(`/enquiries/${ref}/tender/timeline`)
    const main = page.locator('main#content')
    await main.getByRole('button', { name: 'Record addendum' }).click()
    const dialog = page.getByRole('dialog', { name: 'Record an addendum' })
    await dialog.getByLabel('What it changes').fill('Closing extended by a week')
    const w = wallTime(new Date(Date.now() + 16 * 86_400_000), 'Asia/Dubai')
    await dialog
      .getByLabel(/Closing moved to/)
      .fill(`${w.year}-${pad(w.month)}-${pad(w.day)}T12:00`)
    await dialog.getByRole('button', { name: 'Apply addendum' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(main.getByText('Addendum applied.')).toBeVisible()
    await expect(main.getByText(/Addendum 1 · closing moved to .* Plan recalculated/)).toBeVisible()
  })
})
