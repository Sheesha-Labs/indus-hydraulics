import AxeBuilder from '@axe-core/playwright'
import { opsDb as db } from '@indus/ops-db'
import { expect, test } from '../signed-in'

/**
 * S20 · History import. Board 116 (setup): the four sources, the estimate against the one-time budget, the skip card
 * and the promises; Start needs the "no storefront deploy in the last hour" tick and creates exactly one job, then
 * opens its progress. Board 81 (setup step 3): a range creates a draft import only. Axe on both.
 */
test.describe.configure({ mode: 'serial' })
test.setTimeout(240_000)

const started: string[] = []

test.beforeAll(async () => {
  // A running job from an earlier run would send /history-import to its progress.
  await db.importJob.updateMany({
    where: { status: { in: ['running', 'paused'] } },
    data: { status: 'finished' },
  })
})

test.afterAll(async () => {
  await db.importStage.deleteMany({ where: { jobId: { in: started } } })
  await db.importJob.deleteMany({ where: { OR: [{ id: { in: started } }, { status: 'draft' }] } })
})

test('@b116 history import setup: sources, estimate, start', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto('/history-import')
  await expect(page.getByRole('heading', { level: 1, name: 'Bring in the history' })).toBeVisible()
  await expect(page.getByText('Settings / Data / History import')).toBeVisible()
  await expect(page.getByText('Sources', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Zoho Books' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Previous website-admin records' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'What the import never does' })).toContainText(
    'Nothing from the import emails anyone'
  )
  const estimate = page.getByRole('region', { name: 'Estimate' })
  await expect(estimate).toContainText('Counts against a separate one-time budget')
  await expect(estimate.getByRole('status')).not.toHaveText('Working out the time…', {
    timeout: 60_000,
  })
  await expect(estimate.getByRole('status')).not.toContainText('about 3 h')

  const axe = await new AxeBuilder({ page }).include('main').analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )

  const startButton = page.getByRole('button', { name: 'Start import' })
  await expect(startButton).toBeDisabled()
  await page.getByLabel('No storefront deploy or IndexNow submission in the last hour').check()
  await expect(startButton).toBeEnabled()
  const before = await db.importJob.count({ where: { status: 'running' } })
  await startButton.click()
  await page.waitForURL(/\/history-import\/[0-9a-f-]{36}$/, { timeout: 60_000 })
  const id = page.url().split('/').pop()!
  started.push(id)
  expect(await db.importJob.count({ where: { status: 'running' } })).toBe(before + 1)
  const job = await db.importJob.findUniqueOrThrow({
    where: { id },
    select: { startConfirmedAt: true, status: true },
  })
  expect(job.status).toBe('running')
  expect(job.startConfirmedAt).not.toBeNull()
  await db.importJob.update({ where: { id }, data: { status: 'finished' } })
})

test('@b81 setup step 3: a range is a draft import only', async ({ page, signedInAs }) => {
  await signedInAs('owner')
  await page.goto('/setup/history')
  await expect(page.getByText('Read the last 12 months')).toBeVisible()
  await expect(page.getByText('Recommended')).toBeVisible()
  await expect(page.locator('[data-built="setup-history"]')).not.toContainText('2–4 hours')
  await page.getByLabel(/Read the last 24 months/).check()
  await expect
    .poll(
      async () =>
        (await db.importJob.findFirst({
          where: { draftKey: 'setup' },
          select: { monthsBack: true, status: true },
        })) ?? null
    )
    .toEqual({ monthsBack: 24, status: 'draft' })
  const axe = await new AxeBuilder({ page }).analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )
  await page.getByLabel(/Start fresh/).check()
  await page.getByLabel(/Import from Zoho Books/).uncheck()
  await expect.poll(async () => db.importJob.count({ where: { draftKey: 'setup' } })).toBe(0)
})

test('@b117 history import progress: stages, counters, pause and resume, Today row', async ({
  page,
  signedInAs,
}) => {
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const job = await db.importJob.create({
    data: {
      sources: ['gmail_sales', 'zoho_books'],
      monthsBack: 24,
      budgetUsd: 25,
      costUsd: 11.4,
      status: 'running',
      startedAt: new Date(Date.now() - 30 * 60_000),
      startedById: owner.id,
      counters: {
        percent: 46,
        clientsFound: 742,
        suppliersFound: 198,
        enquiriesFound: 1066,
        quotationsFound: 311,
        pricesFound: 4820,
        samples: [],
      },
      stages: {
        create: [
          {
            key: 'reading_mail',
            label: 'Reading mail',
            position: 0,
            status: 'done',
            done: 21300,
            total: 21300,
          },
          {
            key: 'finding_companies',
            label: 'Finding companies',
            position: 1,
            status: 'running',
            done: 8412,
            total: 13560,
          },
          { key: 'finding_enquiries', label: 'Finding enquiries', position: 2 },
          { key: 'reading_attachments', label: 'Reading attachments', position: 3 },
          { key: 'matching_zoho', label: 'Matching Zoho', position: 4 },
          { key: 'ready_to_review', label: 'Ready to review', position: 5 },
        ],
      },
    },
    select: { id: true },
  })
  started.push(job.id)
  await signedInAs('owner')
  await page.goto('/history-import')
  await page.waitForURL(`**/history-import/${job.id}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Import running · 46%' })).toBeVisible()
  const stages = page.getByRole('region', { name: 'Stages' })
  await expect(stages).toContainText('21,300 / 21,300')
  await expect(stages).toContainText('8,412 / 13,560 threads')
  await expect(stages.getByText('queued').first()).toBeVisible()
  await expect(page.getByRole('region', { name: 'Found so far' })).toContainText('742')
  await expect(page.getByRole('region', { name: 'Spent so far' })).toContainText(
    'USD 11.40 of about 25'
  )
  await expect(page.getByRole('region', { name: 'Spent so far' })).toContainText(
    'Working out the time…'
  )
  const axe = await new AxeBuilder({ page }).include('main').analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )

  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Import paused · 46%' })).toBeVisible()
  await expect(page.getByText('nothing is read twice').first()).toBeVisible()
  expect((await db.importJob.findUniqueOrThrow({ where: { id: job.id } })).pausedReason).toBe(
    'person'
  )
  await page.getByRole('button', { name: 'Resume' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Import running · 46%' })).toBeVisible()

  await page.goto('/today')
  await expect(page.getByText('History import 46%')).toBeVisible()
  await db.importJob.update({ where: { id: job.id }, data: { status: 'finished' } })
})

test('@b118 @b119 history import review: companies first, Sure in bulk, merge, enquiries with the INDUS/Q banner', async ({
  page,
  signedInAs,
}) => {
  const tag = `e2e${Date.now()}`
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const job = await db.importJob.create({
    data: {
      sources: ['gmail_sales', 'legacy_admin'],
      monthsBack: 24,
      budgetUsd: 25,
      status: 'reviewing',
      startedById: owner.id,
    },
    select: { id: true },
  })
  started.push(job.id)
  const company = (key: string, name: string, confidence: 'sure' | 'likely', domain: string) =>
    db.importCandidate.create({
      data: {
        jobId: job.id,
        entity: 'company',
        sourceSystem: 'gmail_sales',
        sourceKey: key,
        confidence,
        payload: {
          name,
          type: 'client',
          domains: [domain],
          contacts: [],
          seen: { first: '2025-03-01', last: '2026-11-01' },
          volume: { enquiries: 3, rfqs: 0, threads: 4 },
        },
      },
    })
  await company(
    `domain:${tag}.one.example`,
    `Sample Client One ${tag}`,
    'sure',
    `${tag}.one.example`
  )
  await company(
    `domain:${tag}.two.example`,
    `Sample Client Two ${tag}`,
    'likely',
    `${tag}.two.example`
  )
  await company(
    `public.accounts:${tag}`,
    `Sample Client Two ${tag}`,
    'likely',
    `${tag}.two-site.example`
  )
  await db.importCandidate.create({
    data: {
      jobId: job.id,
      entity: 'enquiry',
      sourceSystem: 'gmail_sales',
      sourceKey: `gmail:sales:${tag}`,
      confidence: 'sure',
      payload: {
        title: 'RFQ hoses',
        clientRef: 'PR-1',
        companyKey: `domain:${tag}.one.example`,
        status: 'won',
        poSeen: true,
        indusQ: [],
        lines: [],
        date: '2026-03-12T08:00:00Z',
      },
    },
  })

  await signedInAs('owner')
  await page.goto(`/history-import/${job.id}/review/enquiries`)
  await page.getByRole('button', { name: 'Accept 1 Sure' }).click()
  await expect(page.getByText('Finish the Companies tab first')).toBeVisible()

  await page.goto(`/history-import/${job.id}/review/companies`)
  await expect(page.getByRole('heading', { level: 1, name: 'Review companies' })).toBeVisible()
  await expect(page.getByText(/3 proposed · 1 Sure · 2 to check/)).toBeVisible()
  const axe = await new AxeBuilder({ page }).include('main').analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )
  await page.getByRole('button', { name: 'Accept 1 Sure' }).click()
  await expect(page.getByText(/3 proposed · 0 Sure · 2 to check/)).toBeVisible()
  const pair = page.getByRole('region', { name: 'Merge pair' })
  await expect(pair).toContainText('Same name')
  await pair.getByRole('button', { name: 'Merge' }).click()
  await expect(page.getByText(/3 proposed · 0 Sure · 0 to check/)).toBeVisible()

  await page.goto(`/history-import/${job.id}/review/enquiries`)
  await expect(
    page.getByRole('heading', { level: 1, name: 'Review enquiries and quotations' })
  ).toBeVisible()
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'Highest INDUS/Q found' })
      .or(page.getByText('Accept 1 Sure'))
  ).toBeVisible()
  await page.getByRole('button', { name: 'Accept 1 Sure' }).click()
  await expect(page.getByRole('button', { name: 'Accept 0 Sure' })).toBeVisible()
  const accepted = await db.importCandidate.findFirstOrThrow({
    where: { jobId: job.id, entity: 'enquiry' },
    select: { status: true, targetId: true },
  })
  expect(accepted.status).toBe('accepted')
  const enquiry = await db.enquiry.findUniqueOrThrow({
    where: { id: accepted.targetId! },
    select: { stage: true, origin: true },
  })
  expect(enquiry).toEqual({ stage: 'won', origin: 'history_import' })

  // Clean up the records this test made (the job is removed in afterAll).
  const recs = await db.importedRecord.findMany({
    where: { jobId: job.id },
    select: { recordType: true, recordId: true },
  })
  await db.importedRecord.deleteMany({ where: { jobId: job.id } })
  await db.enquiry.deleteMany({
    where: { id: { in: recs.filter((r) => r.recordType === 'enquiry').map((r) => r.recordId) } },
  })
  await db.contact.deleteMany({
    where: {
      companyId: { in: recs.filter((r) => r.recordType === 'company').map((r) => r.recordId) },
    },
  })
  await db.company.deleteMany({
    where: { id: { in: recs.filter((r) => r.recordType === 'company').map((r) => r.recordId) } },
  })
  await db.importCandidate.deleteMany({ where: { jobId: job.id } })
})

test('@b120 @b121 history import prices and summary: choose a reading, summary, undo dialog', async ({
  page,
  signedInAs,
}) => {
  const tag = `E2E${Date.now()}`
  const owner = await db.user.findFirstOrThrow({
    where: { role: 'owner', status: 'active' },
    select: { id: true },
  })
  const job = await db.importJob.create({
    data: {
      sources: ['legacy_admin'],
      monthsBack: 24,
      budgetUsd: 25,
      costUsd: 3.2,
      status: 'reviewing',
      startedById: owner.id,
      finishedAt: new Date(),
    },
    select: { id: true },
  })
  started.push(job.id)
  await db.importCandidate.create({
    data: {
      jobId: job.id,
      entity: 'part',
      sourceSystem: 'legacy_admin',
      sourceKey: `price:${tag}`,
      confidence: 'likely',
      payload: {
        norm: `${tag}6316C3`,
        partNumber: `${tag}-6316-C3`,
        description: 'Deep groove ball bearing',
        kind: 'supplier',
        currency: 'EUR',
        printed: '1.240',
        value: '1.240',
        date: '2025-05-02',
        aed: null,
        from: `x:${tag}`,
      },
      flags: {
        ask: ['decimal'],
        readings: [
          { value: '1.240', reading: 'as printed' },
          { value: '1240', reading: 'dot as thousands' },
        ],
      },
    },
  })
  await signedInAs('owner')
  await page.goto(`/history-import/${job.id}/review/prices`)
  await expect(page.getByRole('heading', { level: 1, name: 'Review price history' })).toBeVisible()
  const check = page.getByRole('region', { name: 'Check decimal' })
  await expect(check).toContainText('1.240')
  await expect(page.getByRole('textbox')).toHaveCount(0)
  const axe = await new AxeBuilder({ page }).include('main').analyze()
  expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )
  await check.getByLabel(/dot as thousands/).check()
  await check.getByRole('button', { name: 'Use this reading' }).click()
  await expect
    .poll(
      async () =>
        (
          await db.importCandidate.findFirstOrThrow({
            where: { jobId: job.id, entity: 'part' },
            select: { status: true },
          })
        ).status
    )
    .toBe('accepted')

  await page.goto(`/history-import/${job.id}/summary`)
  await expect(page.getByRole('heading', { level: 1, name: 'Import finished' })).toBeVisible()
  await expect(page.getByText('The Assistant now knows')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Cost' })).toContainText(
    'USD 3.20 of USD 25 one-time budget'
  )
  await expect
    .poll(
      async () =>
        (await db.importJob.findUniqueOrThrow({ where: { id: job.id }, select: { status: true } }))
          .status
    )
    .toBe('finished')
  const axe2 = await new AxeBuilder({ page }).include('main').analyze()
  expect(axe2.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual(
    []
  )
  await page.getByRole('button', { name: 'Undo import…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Undo this import?' })
  await expect(dialog).toContainText('Gmail and Zoho are not touched.')
  await expect(dialog.getByRole('button', { name: 'Undo import' })).toBeDisabled()
  await dialog.getByLabel('Type UNDO to confirm').fill('UNDO')
  await dialog.getByRole('button', { name: 'Undo import' }).click()
  await expect(page.getByText('Undoing…')).toBeVisible()

  const recs = await db.importedRecord.findMany({
    where: { jobId: job.id },
    select: { recordType: true, recordId: true },
  })
  await db.importedRecord.deleteMany({ where: { jobId: job.id } })
  await db.partAlias.deleteMany({
    where: { partId: { in: recs.filter((r) => r.recordType === 'part').map((r) => r.recordId) } },
  })
  await db.part.deleteMany({
    where: { id: { in: recs.filter((r) => r.recordType === 'part').map((r) => r.recordId) } },
  })
  await db.importCandidate.deleteMany({ where: { jobId: job.id } })
})
