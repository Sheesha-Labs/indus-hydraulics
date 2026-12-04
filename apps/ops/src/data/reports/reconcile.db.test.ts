import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../../server/mail-send/testing/fixture'

/**
 * Reports reconcile (S33-T01) on a neutral fixture seeded here: each report's figures equal sums and counts taken
 * straight from the source tables, a Helper without canSeeMargins gets no margin or cost figure, and a settings
 * change moves the overdue counts (thresholds come from settings, not constants).
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))

const { loadOverdueReport, reportContext } = await import('./overdue')
const { loadWinLossReport } = await import('./winloss')
const { loadPipelineReport } = await import('./pipeline')
const PCTX = { currency: 'AED', floorPct: 12, defaultMarginPct: 18, stageProbabilities: {} }

const DAY = 86_400_000
const ctx = async () => ({ ...(await reportContext()), currency: 'AED' })
const D = (n: number) => new Prisma.Decimal(n)

describe.skipIf(!DB_URL)('reports reconcile · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const now = new Date()
  const ids = { client: '', supplier: '', trade: '', owner: '', e: [] as string[] }
  const owner = { id: '', role: 'owner' as const, canSeeMargins: true, canSendSupplierMail: true, canEditChaserRules: true }
  const helper = { id: '00000000-0000-7000-8000-000000000001', role: 'helper' as const, canSeeMargins: false, canSendSupplierMail: false, canEditChaserRules: false }
  let slaBefore: Prisma.JsonValue = null

  const enquiry = async (n: number, data: Partial<Prisma.EnquiryUncheckedCreateInput>) => {
    const e = await su.enquiry.create({
      data: {
        ref: `ENQ-2098-${stamp}${n}`,
        title: `Report fixture ${n}`,
        clientId: ids.client,
        ownerId: ids.owner,
        receivedVia: 'email',
        receivedAt: new Date(now.getTime() - 30 * DAY),
        stage: 'sourcing',
        ...data,
      },
      select: { id: true },
    })
    ids.e.push(e.id)
    return e.id
  }

  const quotation = async (
    enquiryId: string,
    n: number,
    data: Partial<Prisma.QuotationUncheckedCreateInput>,
    line?: { amount: number; costUnitAed: number }
  ) => {
    const q = await su.quotation.create({
      data: { enquiryId, clientId: ids.client, number: `INDUS/Q8${stamp}${n}`, currency: 'AED', vatTreatment: 'export_zero_rated', ...data },
      select: { id: true },
    })
    if (line) {
      const g = await su.tradeGroup.create({ data: { enquiryId, name: 'Fixture group', tradeId: ids.trade }, select: { id: true } })
      const el = await su.enquiryLine.create({
        data: { enquiryId, no: 1, description: 'Fixture line', qty: D(1), tradeGroupId: g.id },
        select: { id: true },
      })
      await su.quotationLine.create({
        data: {
          quotationId: q.id,
          position: 1,
          lineNo: 1,
          description: 'Fixture line',
          qty: D(1),
          uom: 'pc',
          enquiryLineId: el.id,
          rate: D(line.amount),
          amount: D(line.amount),
          costUnitAed: D(line.costUnitAed),
        },
      })
    }
    return q.id
  }

  beforeAll(async () => {
    ids.owner = (await su.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' }, orderBy: { createdAt: 'asc' }, select: { id: true } })).id
    owner.id = ids.owner
    ids.client = (await su.company.create({ data: { name: `Report Fixture Client ${stamp}`, isClient: true }, select: { id: true } })).id
    ids.supplier = (await su.company.create({ data: { name: `Report Fixture Supplier ${stamp}`, isSupplier: true }, select: { id: true } })).id
    ids.trade = (await su.trade.create({ data: { name: `Report Fixture Trade ${stamp}`, slug: `report-fixture-${stamp}` }, select: { id: true } })).id
    slaBefore = (await su.settingsEntry.findUniqueOrThrow({ where: { key: 'reports.sla' } })).value

    // 1 won · 1000 sell, 800 landed.
    const e1 = await enquiry(1, { stage: 'won', closedAt: new Date(now.getTime() - 5 * DAY) })
    await quotation(e1, 1, {
      status: 'won', sentAt: new Date(now.getTime() - 20 * DAY), wonAt: new Date(now.getTime() - 5 * DAY),
      total: D(1000), sellTotalAed: D(1000), landedTotalAed: D(800), grossProfitAed: D(200), marginPct: D(20),
    }, { amount: 1000, costUnitAed: 800 })
    // 2 lost on price · ours 1100, winner 900.
    const e2 = await enquiry(2, {
      stage: 'lost', lostReason: 'price', lostWinningPrice: D(900), lostWinningCcy: 'AED', closedAt: new Date(now.getTime() - 3 * DAY),
    })
    await quotation(e2, 2, {
      status: 'lost', sentAt: new Date(now.getTime() - 15 * DAY), lostAt: new Date(now.getTime() - 3 * DAY),
      total: D(1100), sellTotalAed: D(1100), landedTotalAed: D(950), grossProfitAed: D(150), marginPct: D(13.6364),
    })
    // 3 quoted · 2000, no own probability → the stage probability.
    const e3 = await enquiry(3, { stage: 'quoted' })
    await quotation(e3, 3, {
      status: 'sent', sentAt: new Date(now.getTime() - 2 * DAY), total: D(2000), sellTotalAed: D(2000),
      grossProfitAed: D(300), marginPct: D(15), expectedPoAt: new Date(now.getTime() + 35 * DAY),
    })
    // 4 sourcing · estimate 100–300 → 200.
    await enquiry(4, { stage: 'sourcing', estValueMin: D(100), estValueMax: D(300), estCurrency: 'AED' })
    // 5 quotes in · last confirmed supplier quote 10 days ago, nothing sent → overdue.
    const e5 = await enquiry(5, { stage: 'quotes_in' })
    await su.supplierQuote.create({
      data: { enquiryId: e5, supplierId: ids.supplier, receivedAt: new Date(now.getTime() - 10 * DAY), status: 'confirmed', confirmedAt: new Date(now.getTime() - 10 * DAY) },
    })
  })

  afterAll(async () => {
    await su.settingsEntry.update({ where: { key: 'reports.sla' }, data: { value: slaBefore as Prisma.InputJsonValue } })
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.quotation_line WHERE "quotationId" IN (SELECT id FROM ops.quotation WHERE "enquiryId" = ANY($1::uuid[]))`, ids.e)
      await t.$executeRawUnsafe(`DELETE FROM ops.quotation WHERE "enquiryId" = ANY($1::uuid[])`, ids.e)
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_quote WHERE "enquiryId" = ANY($1::uuid[])`, ids.e)
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry_line WHERE "enquiryId" = ANY($1::uuid[])`, ids.e)
      await t.$executeRawUnsafe(`DELETE FROM ops.trade_group WHERE "enquiryId" = ANY($1::uuid[])`, ids.e)
      await t.$executeRawUnsafe(`DELETE FROM ops.search_document WHERE "recordId" = ANY($1::uuid[])`, ids.e)
      await t.$executeRawUnsafe(`DELETE FROM ops.activity_event WHERE "enquiryId" = ANY($1::uuid[])`, ids.e)
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = ANY($1::uuid[])`, ids.e)
      await t.$executeRawUnsafe(`DELETE FROM ops.trade WHERE id = $1::uuid`, ids.trade)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = ANY($1::uuid[])`, [ids.client, ids.supplier])
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('win and loss: outcomes, price gap and won value by trade match the fixture', async () => {
    const r = await loadWinLossReport('12m', owner, 'AED', now)
    const mine = r.enquiries.filter((x) => ids.e.includes(x.enquiryId))
    const by = (o: string) => mine.filter((x) => x.outcome === o)
    expect(by('won').map((x) => x.value)).toEqual([1000])
    expect(by('lost')).toHaveLength(1)
    expect(by('lost')[0]).toMatchObject({ lostReason: 'price', ourTotal: 1100, winning: 900, priceGapPct: -18.18, landed: 950 })
    expect(by('open').map((x) => x.ourTotal)).toEqual([2000])
    const trade = r.trades.filter((t) => t.tradeId === ids.trade)
    expect(trade).toEqual([{ tradeId: ids.trade, tradeName: `Report Fixture Trade ${stamp}`, outcome: 'won', enquiries: 1, sell: 1000 }])
    expect(r.fx).toEqual({ currency: 'AED', rateToAed: 1, rateDate: null })
  })

  it('win and loss: counts equal the decided enquiries counted from the source tables', async () => {
    const from = new Date(r12(now))
    const r = await loadWinLossReport('12m', owner, 'AED', now)
    const [direct] = await su.$queryRaw<Array<{ won: bigint; lost: bigint }>>`
      SELECT count(*) FILTER (WHERE e.stage = 'won') AS won, count(*) FILTER (WHERE e.stage = 'lost') AS lost
        FROM ops.enquiry e
       WHERE e."mergedIntoId" IS NULL AND e.stage IN ('won', 'lost')
         AND EXISTS (SELECT 1 FROM ops.quotation q WHERE q."enquiryId" = e.id AND q."sentAt" IS NOT NULL
                        AND q.status NOT IN ('superseded', 'cancelled'))
         AND (SELECT coalesce(q."wonAt", q."lostAt", e."closedAt") FROM ops.quotation q
               WHERE q."enquiryId" = e.id AND q."sentAt" IS NOT NULL AND q.status NOT IN ('superseded', 'cancelled')
               ORDER BY q."sentAt" DESC LIMIT 1) BETWEEN ${from} AND ${now}`
    expect(r.enquiries.filter((x) => x.outcome === 'won')).toHaveLength(Number(direct!.won))
    expect(r.enquiries.filter((x) => x.outcome === 'lost')).toHaveLength(Number(direct!.lost))
  })

  it('pipeline: value, effective probability and weighted value per enquiry', async () => {
    const r = await loadPipelineReport('all', owner, PCTX, now)
    const mine = new Map(r.enquiries.filter((x) => ids.e.includes(x.enquiryId)).map((x) => [x.ref.slice(-1), x]))
    expect(mine.get('3')).toMatchObject({ column: 'quoted', value: 2000, valueSource: 'quotation', effectiveProbabilityPct: 55, weighted: 1100, quotedAwaitingPo: true, marginPct: 15, grossProfit: 300 })
    expect(mine.get('4')).toMatchObject({ column: 'sourcing', value: 200, valueSource: 'estimate', effectiveProbabilityPct: 25, weighted: 50 })
    expect(mine.get('5')).toMatchObject({ column: 'quotes_in', value: 0, valueSource: 'none', effectiveProbabilityPct: 40, weighted: 0 })
    expect(mine.has('1') || mine.has('2')).toBe(false)
  })

  it('pipeline: open value and weighted totals equal sums over the source tables', async () => {
    const r = await loadPipelineReport('all', owner, PCTX, now)
    const total = r.enquiries.reduce((s, x) => s + x.value, 0)
    const [direct] = await su.$queryRaw<Array<{ v: Prisma.Decimal }>>`
      SELECT coalesce(sum(round(coalesce(q."sellTotalAed",
               q.total * CASE WHEN q.currency = 'AED' THEN 1 ELSE coalesce(q."fxRateToAed", 1) END,
               ((e."estValueMin" + e."estValueMax") / 2) * CASE WHEN e."estCurrency" IS NULL OR e."estCurrency" = 'AED' THEN 1
                 ELSE (SELECT r."rateToAed" FROM ops.fx_rate r WHERE r.currency = e."estCurrency" ORDER BY r."rateDate" DESC LIMIT 1) END,
               0), 2)), 0) AS v
        FROM ops.enquiry e
        LEFT JOIN LATERAL (SELECT * FROM ops.quotation x WHERE x."enquiryId" = e.id AND x.status NOT IN ('superseded', 'cancelled')
                            ORDER BY x."createdAt" DESC LIMIT 1) q ON true
       WHERE e.stage NOT IN ('won', 'lost', 'regretted', 'closed') AND e."mergedIntoId" IS NULL`
    expect(total).toBeCloseTo(Number(direct!.v), 2)
  })

  it('margins: monthly sell and gross profit equal the priced lines of sent quotations', async () => {
    const r = await loadPipelineReport('all', owner, PCTX, now)
    const sell = (r.margins?.months ?? []).reduce((s, m) => s + m.sell, 0)
    const gp = (r.margins?.months ?? []).reduce((s, m) => s + m.grossProfit, 0)
    const [direct] = await su.$queryRaw<Array<{ sell: Prisma.Decimal; gp: Prisma.Decimal }>>`
      SELECT coalesce(sum(round(coalesce(l.amount, 0) * CASE WHEN q.currency = 'AED' THEN 1 ELSE coalesce(q."fxRateToAed", 1) END, 2)), 0) AS sell,
             coalesce(sum(round(coalesce(l.amount, 0) * CASE WHEN q.currency = 'AED' THEN 1 ELSE coalesce(q."fxRateToAed", 1) END
                                - coalesce(l."costUnitAed", 0) * l.qty, 2)), 0) AS gp
        FROM ops.quotation q JOIN ops.quotation_line l ON l."quotationId" = q.id AND l.status = 'priced'
        JOIN ops.enquiry e ON e.id = q."enquiryId"
       WHERE q."sentAt" IS NOT NULL AND q.status NOT IN ('cancelled', 'draft', 'awaiting_approval')
         AND date_trunc('month', q."sentAt" AT TIME ZONE 'Asia/Dubai')::date >= ${new Date(r12(now))}::date`
    expect(sell).toBeCloseTo(Number(direct!.sell), 1)
    expect(gp).toBeCloseTo(Number(direct!.gp), 1)
    const fixtureTrade = r.margins?.trades.find((t) => t.tradeId === ids.trade)
    expect(fixtureTrade).toMatchObject({ sell: 1000, grossProfit: 200 })
  })

  it('overdue: the quotation not sent is listed for its owner, and invoices total their outstanding amount', async () => {
    const r = await loadOverdueReport({ scope: 'everyone' }, owner, await ctx())
    const mine = r.items.filter((i) => i.itemType === 'quotation_not_sent' && i.ref === `ENQ-2098-${stamp}5`)
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ waitsOn: 'owner', waitsOnUserId: ids.owner })
    const invoices = r.items.filter((i) => i.itemType === 'invoice').reduce((s, i) => s + (i.valueAed ?? 0), 0)
    const [direct] = await su.$queryRaw<Array<{ v: Prisma.Decimal }>>`
      SELECT coalesce(sum(round((coalesce(i."amountDue", i.total) - coalesce(i."amountPaid", 0)) * coalesce(i."fxRateToAed", 1), 2)), 0) AS v
        FROM ops.client_invoice i
       WHERE i.status IN ('sent', 'part_paid', 'short_paid', 'overdue') AND i."writtenOffAt" IS NULL
         AND i."dueAt" IS NOT NULL AND (i."dueAt" + time '23:59') AT TIME ZONE 'Asia/Dubai' < now()`
    expect(invoices).toBeCloseTo(Number(direct!.v), 2)
    const me = await loadOverdueReport({ scope: 'me' }, owner, await ctx())
    expect(me.items.every((i) => i.waitsOnUserId === ids.owner)).toBe(true)
    expect(me.items.some((i) => i.waitsOn === 'assistant')).toBe(false)
  })

  it('overdue: raising the threshold in settings removes the item (no constant)', async () => {
    const sla = slaBefore as { quotationNotSent: { afterWorkingDaysFromLastSupplierQuote: number } } & Record<string, unknown>
    await su.settingsEntry.update({
      where: { key: 'reports.sla' },
      data: { value: { ...sla, quotationNotSent: { afterWorkingDaysFromLastSupplierQuote: 20 } } },
    })
    const r = await loadOverdueReport({ scope: 'everyone' }, owner, await ctx())
    expect(r.items.some((i) => i.ref === `ENQ-2098-${stamp}5`)).toBe(false)
    await su.settingsEntry.update({ where: { key: 'reports.sla' }, data: { value: slaBefore as Prisma.InputJsonValue } })
    const back = await loadOverdueReport({ scope: 'everyone' }, owner, await ctx())
    expect(back.items.some((i) => i.ref === `ENQ-2098-${stamp}5`)).toBe(true)
  })

  it('masking: a Helper without canSeeMargins gets no margin, cost or gross profit figure', async () => {
    const p = await loadPipelineReport('all', helper, PCTX, now)
    expect(p.marginsHidden).toBe(true)
    expect(p.margins).toBeNull()
    expect(p.enquiries.every((x) => x.marginPct === null && x.grossProfit === null)).toBe(true)
    const w = await loadWinLossReport('12m', helper, 'AED', now)
    expect(w.marginsHidden).toBe(true)
    expect(w.enquiries.every((x) => x.landed === null)).toBe(true)
    const o = await loadOverdueReport({ scope: 'everyone' }, helper, await ctx())
    expect(o.marginsHidden).toBe(true)
    expect(o.rows.every((x) => x.marginPct === null)).toBe(true)
    const ownerView = await loadPipelineReport('all', owner, PCTX, now)
    expect(ownerView.marginsHidden).toBe(false)
  })
})

/** The 12-month window start (Dubai), as the reports compute it. */
function r12(now: Date): string {
  const w = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit' }).format(now)
  const [y, m] = w.split('-').map(Number) as [number, number]
  const d = new Date(Date.UTC(y, m - 1 - 11, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01T00:00:00+04:00`
}
