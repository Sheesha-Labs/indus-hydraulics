import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S17-T07 on the local database: a stored EUR rate 2.6% above the quotation's snapshot raises ONE "FX moved" request
 * for it (the same rate date asks with the same id); 1.5% raises none; "Keep prices" records the rates so the same
 * move is not raised again. The states read in severity order with one recovery each.
 */
const DB_URL = localDatabaseUrl()
const emitted: { name: string; id?: string; data: Record<string, unknown> }[] = []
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
  emitEventOrThrow: async (e: { name: string; id?: string; data: Record<string, unknown> }) => {
    emitted.push(e)
  },
  emitEvent: async (e: { name: string; id?: string; data: Record<string, unknown> }) => {
    emitted.push(e)
    return true
  },
}))

const TAG = `s17f${Date.now().toString(36)}`
// Far-future rate days, different on every run: ops_app may not delete a rate, so a fixed day would collide with the
// stale rows an earlier run left behind.
const FAR = new Date(Date.UTC(2999, 0, 1) + (Math.floor(Date.now() / 1000) % 360) * 86_400_000)
const FARTHER = new Date(FAR.getTime() + 86_400_000)
const day = (d: Date) => d.toISOString().slice(0, 10)

describe.skipIf(!DB_URL)('FX moved and quotation states · local database', () => {
  let quotationId: string
  let eur = '0'
  const asks = () =>
    emitted.filter(
      (e) =>
        e.name === 'ops/action.requested' &&
        e.data.subjectId === quotationId &&
        String(e.data.sourceVersion).startsWith('fx:')
    )

  beforeAll(async () => {
    await import('../assistant/actions')
    const w = await (
      await import('../quotes/testing/compare-seed')
    ).seedCompareWorld(opsDb, {
      tag: TAG,
      ref: `ENQ-2026-${String(Date.now() % 9000).padStart(4, '0')}`,
    })
    const owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true, initials: true },
    })
    await (
      await import('../quotes/selection')
    ).selectScenario({ ref: w.ref, scenario: 'lowest_landed' }, owner)
    quotationId = (
      await (await import('../pricing/price-quotation')).priceQuotation(w.enquiryId, owner)
    ).quotationId
    const q = await opsDb.quotation.findUniqueOrThrow({
      where: { id: quotationId },
      select: { fxSnapshot: true },
    })
    eur = (q.fxSnapshot as { rates: Record<string, string> }).rates.EUR ?? '3.9810'
  }, 120_000)

  afterAll(async () => {
    // ops_app may not delete a rate: the test's rows are marked stale, as a failed day is (never read again).
    await opsDb.fxRate.updateMany({
      where: { rateDate: { in: [FAR, FARTHER] } },
      data: { stale: true },
    })
    await (await import('../sourcing/testing/chasing-seed')).releaseSeedMailboxes(opsDb)
  })

  const store = (date: Date, factor: number) =>
    opsDb.fxRate.create({
      data: {
        currency: 'EUR',
        rateToAed: (Number(eur) * factor).toFixed(6),
        rateDate: date,
        source: 'cbuae',
      },
    })

  it('1.5% raises nothing', async () => {
    await store(FAR, 1.015)
    emitted.length = 0
    await (await import('../pricing/reprice-fx')).checkFxForOpenQuotations(day(FAR))
    expect(asks()).toHaveLength(0)
  })

  it('2.6% raises one card per quotation; the same rate date asks with the same id', async () => {
    await store(FARTHER, 1.026)
    emitted.length = 0
    const fx = await import('../pricing/reprice-fx')
    await fx.checkFxForOpenQuotations(day(FARTHER))
    await fx.checkFxForOpenQuotations(day(FARTHER))
    expect(asks()).toHaveLength(2)
    expect(new Set(asks().map((a) => a.id)).size).toBe(1)
    const r = await fx.fxEffectFor(quotationId)
    expect(r!.effect.exceeds).toBe(true)
    expect(Number(r!.effect.landedDeltaAed)).toBeGreaterThan(0)
  })

  it('Keep prices records the rates; the same move is not raised again', async () => {
    const fx = await import('../pricing/reprice-fx')
    const latest = (await fx.fxEffectFor(quotationId))!.latest
    const any = await opsDb.assistantAction.findFirstOrThrow({ select: { id: true } })
    const owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true },
    })
    await opsDb.$transaction((tx) =>
      fx.keepPricesForFxIn(tx, { quotationId, latest, by: owner.id, actionId: any.id })
    )
    emitted.length = 0
    await fx.checkFxForOpenQuotations(day(FARTHER))
    expect(asks()).toHaveLength(0)
  })

  it('states read most severe first, one recovery each', async () => {
    const { quotationStates } = await import('./states')
    const s = await quotationStates(quotationId, {
      seeded: false,
      bankConfirmed: false,
      stampOnFile: false,
    })
    expect(s.map((x) => x.key).slice(0, 3)).toEqual(['bank', 'numbering', 'stamp'])
    expect(s.find((x) => x.key === 'numbering')!.text).toMatch(
      /^Quotation numbers start at the cutover/
    )
    expect(s.find((x) => x.key === 'stamp')!.action).toEqual({
      kind: 'no_stamp',
      label: 'Make without stamp',
    })
    await opsDb.quotation.update({ where: { id: quotationId }, data: { stampMode: 'no_stamp' } })
    const after = await quotationStates(quotationId, {
      seeded: true,
      bankConfirmed: true,
      stampOnFile: false,
    })
    expect(after.some((x) => ['bank', 'numbering', 'stamp'].includes(x.key))).toBe(false)
  })
})
