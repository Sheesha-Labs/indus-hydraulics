import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { compare } from '@indus/ops-core'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S17-T02 on the local database: the draft quotation is built from the S16 picks (landed AED, the margin from
 * Settings when there is no history, rounding up to AED 5), re-running reprices in place with the version moved, a
 * stale version is refused, the slider below the floor produces ONE #19 request for the whole quotation, its card
 * records the reason once on every such line, the price guard is stored, and a Helper without margins gets the sell
 * view with no cost or margin anywhere in it.
 */
const DB_URL = localDatabaseUrl()
const emitted: { name: string; data: Record<string, unknown> }[] = []
vi.mock('@sentry/nextjs', () => ({
  captureException: () => undefined,
  captureMessage: () => undefined,
  withScope: () => undefined,
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string; data: Record<string, unknown> }) => {
    emitted.push(e)
  },
  emitEvent: async (e: { name: string; data: Record<string, unknown> }) => {
    emitted.push(e)
    return true
  },
}))

const TAG = `s17p${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('Pricing · local database', () => {
  let w: Awaited<ReturnType<typeof import('../quotes/testing/compare-seed').seedCompareWorld>>
  let pq: typeof import('./price-quotation')
  let after: typeof import('./after')
  let data: typeof import('../../data/pricing')
  let owner: { id: string; initials: string }

  beforeAll(async () => {
    await import('../assistant/actions')
    pq = await import('./price-quotation')
    after = await import('./after')
    data = await import('../../data/pricing')
    w = await (
      await import('../quotes/testing/compare-seed')
    ).seedCompareWorld(opsDb, {
      tag: TAG,
      ref: `ENQ-2026-${String(Date.now() % 9000).padStart(4, '0')}`,
    })
    owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true, initials: true },
    })
    const sel = await import('../quotes/selection')
    await sel.selectScenario({ ref: w.ref, scenario: 'lowest_landed' }, owner)
  }, 90_000)

  afterAll(async () => {
    await (await import('../sourcing/testing/chasing-seed')).releaseSeedMailboxes(opsDb)
  })

  const lines = (quotationId: string) =>
    opsDb.quotationLine.findMany({
      where: { quotationId },
      orderBy: { position: 'asc' },
      select: {
        lineNo: true,
        status: true,
        rate: true,
        costUnitAed: true,
        marginPct: true,
        roundingApplied: true,
        floorException: true,
        floorReason: true,
        enquiryLineId: true,
      },
    })

  it('builds the draft from the picks: landed AED, default margin, rounded up to AED 5', async () => {
    const r = await pq.priceQuotation(w.enquiryId, owner)
    expect(r.created).toBe(true)
    const q = await opsDb.quotation.findUniqueOrThrow({
      where: { id: r.quotationId },
      select: { status: true, number: true, currency: true, subtotal: true, landedTotalAed: true },
    })
    expect(q).toMatchObject({ status: 'draft', number: null, currency: 'AED' })
    const all = await lines(r.quotationId)
    // Every enquiry line is on the quotation; the four with a pick are priced, the rest wait for a price.
    const ls = all.filter((l) => w.lineIds.includes(l.enquiryLineId!))
    expect(ls).toHaveLength(4)
    expect(
      all
        .filter((l) => !w.lineIds.includes(l.enquiryLineId!))
        .every((l) => l.status === 'price_to_follow')
    ).toBe(true)
    for (const l of ls) {
      expect(l.status).toBe('priced')
      // 18% default, rounded up to a multiple of 5 (10 above 5,000): never below the unrounded price
      expect(Number(l.rate) % 5).toBe(0)
      expect(Number(l.marginPct)).toBeGreaterThanOrEqual(18)
      expect(l.roundingApplied).toMatch(/^up_to_/)
    }
    expect(compare(q.landedTotalAed!.toString(), '0')).toBe(1)
  })

  it('re-running reprices in place; a stale version is refused', async () => {
    const before = await pq.openQuotationOf(w.enquiryId)
    const r = await pq.priceQuotation(w.enquiryId, owner)
    expect(r).toMatchObject({
      quotationId: before!.id,
      created: false,
      version: before!.version + 1,
    })
    await expect(
      pq.priceQuotation(w.enquiryId, owner, {
        change: { kind: 'global', pct: '20' },
        expectedVersion: before!.version,
      })
    ).rejects.toThrow('changed while you were editing')
  })

  it('a line rate typed by a person is kept and its margin back-computed', async () => {
    const q = (await pq.openQuotationOf(w.enquiryId))!
    const line = w.lineIds[0]!
    await pq.priceQuotation(w.enquiryId, owner, {
      change: { kind: 'line_rate', enquiryLineId: line, rate: '99.99' },
      expectedVersion: q.version,
    })
    const l = (await lines(q.id)).find((x) => x.enquiryLineId === line)!
    expect(l.rate!.toString()).toBe('99.99')
    expect(l.roundingApplied).toBe('manual')
    // the slider leaves it alone
    const q2 = (await pq.openQuotationOf(w.enquiryId))!
    await pq.priceQuotation(w.enquiryId, owner, {
      change: { kind: 'global', pct: '25' },
      expectedVersion: q2.version,
    })
    expect((await lines(q.id)).find((x) => x.enquiryLineId === line)!.rate!.toString()).toBe(
      '99.99'
    )
    // back to the slider
    const q3 = (await pq.openQuotationOf(w.enquiryId))!
    await pq.priceQuotation(w.enquiryId, owner, {
      change: { kind: 'line_margin', enquiryLineId: line, pct: null },
      expectedVersion: q3.version,
    })
    expect(
      Number((await lines(q.id)).find((x) => x.enquiryLineId === line)!.marginPct)
    ).toBeGreaterThanOrEqual(25)
  })

  it('the slider below the floor: one #19 request for the whole quotation; its card records the reason once', async () => {
    const q = (await pq.openQuotationOf(w.enquiryId))!
    emitted.length = 0
    const r = await pq.priceQuotation(w.enquiryId, owner, {
      change: { kind: 'global', pct: '8' },
      expectedVersion: q.version,
    })
    // Rounding up to AED 5 lifts a cheap line over the floor; every other priced line sits below it.
    const below = (await lines(r.quotationId)).filter(
      (l) => l.status === 'priced' && Number(l.marginPct) < 12
    )
    expect(below.length).toBeGreaterThan(1)
    expect(r.belowFloor.sort()).toEqual(below.map((l) => l.lineNo).sort())
    await after.afterPricing(w.enquiryId, r)
    const asks = emitted.filter(
      (e) => e.name === 'ops/action.requested' && e.data.actionKey === 'price_quotation'
    )
    expect(asks.map((a) => String(a.data.sourceVersion).split(':')[0]).sort()).toEqual(
      expect.arrayContaining(['price'])
    )
    expect(asks.filter((a) => String(a.data.sourceVersion).startsWith('price:'))).toHaveLength(1)

    const def = (await import('../assistant/actions/price-quotation')).default
    const request = {
      actionKey: 'price_quotation',
      subjectType: 'quotation' as const,
      subjectId: r.quotationId,
      enquiryId: w.enquiryId,
      trigger: 'test',
      origin: 'live' as const,
      sourceVersion: `price:v${r.version}`,
    }
    const g = await def.gather({ request })
    const failing = {
      call: async () => ({ ok: false, costUsd: '0', callIds: [], reason: 'refused' }),
    }
    const p = await def.propose(g.input, failing as never)
    if (!p.ok) throw new Error('propose failed')
    const v = await def.verify(p.out, g.input)
    const card = def.toProposal(v, g.input)
    expect(card.headline).toMatch(new RegExp(`${below.length} lines below the 12% floor`))
    expect(card.options?.map((o) => o.key)).toEqual([
      'maker_offer',
      'strategic',
      'competition',
      'keep_floor',
    ])
    // Activity rows reference an action: any existing one stands in for the card in this unit test.
    const anyAction = await opsDb.assistantAction.findFirstOrThrow({
      select: { id: true, ref: true },
    })
    await opsDb.$transaction((tx) =>
      def.effect(tx, v, {
        actionId: anyAction.id,
        ref: anyAction.ref,
        request,
        level: 'draft_and_ask',
        chosenOption: 'strategic',
        decidedById: owner.id,
      })
    )
    const after2 = await lines(r.quotationId)
    for (const b of below) {
      const l = after2.find((x) => x.lineNo === b.lineNo)!
      expect(l).toMatchObject({
        floorException: true,
        floorReason: 'Strategic client or a first order',
      })
    }
    expect(after2.filter((l) => l.floorException)).toHaveLength(below.length)
  })

  it('the price guard is stored on the quotation', async () => {
    const q = (await pq.openQuotationOf(w.enquiryId))!
    const g = await (await import('./guard')).runGuardFor(q.id)
    const stored = await opsDb.quotation.findUniqueOrThrow({
      where: { id: q.id },
      select: { priceGuard: true, priceGuardRunAt: true },
    })
    expect(stored.priceGuardRunAt).not.toBeNull()
    expect((stored.priceGuard as { hash: string }).hash).toBe(g.hash)
  })

  it('board 107: a judgement call on a line reprices it on approval, logs the exception and the habit', async () => {
    const q = (await pq.openQuotationOf(w.enquiryId))!
    const line = w.lineIds[1]!
    const run = await (
      await import('../assistant/testing/run-action')
    ).runActionForTest({
      actionKey: 'price_quotation',
      subjectType: 'quotation',
      subjectId: q.id,
      enquiryId: w.enquiryId,
      trigger: 'test',
      origin: 'manual',
      sourceVersion: `judge:below_floor_line:${line}@${Date.now()}`,
      hint: JSON.stringify({ value: '9.8', note: 'The maker offered them directly' }),
    })
    expect(run.state).toBe('proposed')
    const row = await opsDb.assistantAction.findUniqueOrThrow({
      where: { id: run.actionId },
      select: { version: true, headline: true, options: true, confidence: true, checks: true },
    })
    expect(row.headline).toMatch(/^Quote line \d+ at 9\.8% \(floor 12%\)$/)
    expect((row.options as { key: string }[]).map((o) => o.key)).toEqual([
      'approve_at',
      'keep_floor',
      'ask_supplier',
    ])
    expect(row.confidence).toBe('likely')
    const decisions = await import('../assistant/decisions')
    const who = { ...owner, role: 'owner' as const, canSeeMargins: true, canSendSupplierMail: true }
    const signals = await opsDb.preferenceSignal.count({ where: { actionKey: 'price_quotation' } })
    await decisions.approve(
      { actionId: run.actionId, version: row.version, optionValue: 'approve_at' },
      who
    )
    const l = (await lines(q.id)).find((x) => x.enquiryLineId === line)!
    expect(l.floorException).toBe(true)
    expect(l.floorReason).toMatch(/^Judgement call: Approve at 9\.8%/)
    expect(Number(l.marginPct)).toBeLessThan(12)
    expect(await opsDb.preferenceSignal.count({ where: { actionKey: 'price_quotation' } })).toBe(
      signals + 1
    )
  })

  it('a Helper without margins gets the sell view: no cost or margin field anywhere', async () => {
    const v = await data.getPricing(w.ref, { role: 'helper', canSeeMargins: false })
    if (!v || v === 'none') throw new Error('no pricing')
    expect(v.view).toBe('sell')
    const json = JSON.stringify(v)
    expect(json).not.toMatch(/margin|landed|markup|cost|grossProfit|cashNeed|source/i)
    const owner = await data.getPricing(w.ref, { role: 'owner', canSeeMargins: true })
    expect(owner !== 'none' && owner?.view).toBe('margins')
  })
})
