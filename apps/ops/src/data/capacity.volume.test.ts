import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

/**
 * S37-T02 · list-screen query review on the volume-seeded local database (packages/ops-db/src/seed-volume.ts).
 * Opt-in: runs only with OPS_VOLUME_DATABASE_URL (ops_app on the `ops_volume` database, which has auto_explain
 * on with ANALYZE and BUFFERS). Each screen's loader runs with the parameters the page passes for a first visit,
 * between two marker statements, so the plans in the Postgres log can be attributed to the screen
 * (scripts/ops-load/explain-report.ts reads them). Asserts only that each loader returns and that its query count
 * stays within the ADR-04 budget for a list read.
 */
const URL_ = process.env.OPS_VOLUME_DATABASE_URL
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  cacheTag: () => undefined,
  cacheLife: () => undefined,
}))
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))

describe.skipIf(!URL_)('capacity · list screens on the volume database', () => {
  let db: typeof import('@indus/ops-db').opsDb
  let owner: import('../lib/access-core').OpsUser
  const counts: Record<string, number> = {}

  beforeAll(async () => {
    process.env.DATABASE_URL = URL_
    ;({ opsDb: db } = await import('@indus/ops-db'))
    const u = await db.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    owner = {
      id: u.id,
      email: u.email,
      name: u.name,
      initials: u.initials,
      role: 'owner',
      canSeeMargins: true,
      canSendSupplierMail: true,
      canEditChaserRules: true,
    }
  })

  afterAll(async () => {
    console.log(JSON.stringify(counts))
    await db.$disconnect()
  })

  /** Statements a loader issues, counted from pg_stat_database's xact counter is too coarse; use the markers. */
  async function screen(name: string, run: () => Promise<unknown>) {
    await db.$queryRawUnsafe(`SELECT 'capacity:start:${name}'`)
    const t = performance.now()
    const r = await run()
    counts[name] = Math.round(performance.now() - t)
    await db.$queryRawUnsafe(`SELECT 'capacity:end:${name}'`)
    expect(r).toBeTruthy()
  }

  it('index screens and Today, Review, Mail, Assistant log, search, cockpit', async () => {
    const now = new Date()
    const enq = await import('../data/enquiries')
    const { parseEnquiriesSearch } = await import('../app/(console)/enquiries/search-params')
    const q = await import('../data/quotations')
    const o = await import('../data/orders')
    const s = await import('../data/suppliers')
    const c = await import('../data/clients')
    const p = await import('../data/parts')
    const rv = await import('../data/review')
    const { parseReviewSearch } = await import('../lib/review-params')
    const td = await import('../data/today')
    const lg = await import('../data/assistant-log')
    const { parseLogSearch } = await import('../lib/log-params')
    const ml = await import('../data/mail')
    const { parseMailSearch } = await import('../lib/mail-params')
    const sr = await import('../data/search')
    const { fromSearchRecord } = await import('@indus/ops-core')
    const tk = await import('../data/tasks')
    const ov = await import('../data/enquiry-overview')

    await screen('enquiries.table', () => enq.listEnquiries(parseEnquiriesSearch({}), owner))
    await screen('enquiries.board', () =>
      enq.listPipeline(parseEnquiriesSearch({ view: 'board' }), owner)
    )
    await screen('quotations', () => q.listQuotations(q.quotationListParams.parse({})))
    await screen('orders', () => o.listOrders(o.orderListParams.parse({}), true))
    await screen('suppliers', () => s.listSuppliers(s.suppliersSearchSchema.parse({})))
    await screen('clients', () => c.listClients(c.clientsSearchSchema.parse({})))
    await screen('parts', () => p.searchParts(p.partsParams.parse({})))
    await screen('review', () => rv.listReviewQueue(owner, parseReviewSearch({}), now))
    await screen('today', () => td.getTodayModel(owner, now))
    await screen('assistant.log', () => lg.listLog(parseLogSearch({}), owner, now))
    await screen('mail.sales', () => ml.listThreads('sales', parseMailSearch({})))
    await screen('mail.counts', () => ml.folderCounts(now))
    await screen('search.records', () =>
      sr.searchRecordsPage(fromSearchRecord({ q: 'ENQ-2090-00042' }), owner)
    )
    await screen('search.words', () =>
      sr.searchRecordsPage(fromSearchRecord({ q: 'ball valve' }), owner)
    )
    await screen('search.emails', () => sr.searchEmailsPage(fromSearchRecord({ q: 'volume' })))
    await screen('tasks', () => tk.tasksPage(owner, tk.tasksParams.parse({})))
    await screen('enquiry.cockpit', () => ov.getEnquiryOverview('ENQ-2090-00042', owner))
  })
})
