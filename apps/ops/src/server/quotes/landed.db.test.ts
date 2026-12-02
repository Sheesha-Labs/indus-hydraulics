import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S16-T01 on the local database: a person's confirm lands every mapped line (fallbacks labelled when there is no
 * data); recomputing unchanged inputs writes nothing and keeps one current row per quote line; an override records
 * who and why, survives a recompute, and clearing it brings the default back; an HS code turns duty into data.
 */
const DB_URL = localDatabaseUrl()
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
  emitEventOrThrow: async () => undefined,
  emitEvent: async () => true,
}))

const TAG = `s16l${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('landed cost · local database', () => {
  let landed: typeof import('./landed')
  let quoteId: string
  let owner: { id: string; initials: string }
  const current = () =>
    opsDb.landedCost.findMany({
      where: { supplierQuoteLine: { quoteId }, isCurrent: true },
      orderBy: { supplierUnitPrice: 'asc' },
      include: { components: true },
    })

  beforeAll(async () => {
    const seed = await import('./testing/quote-seed')
    const manage = await import('./manage')
    landed = await import('./landed')
    const s = await seed.seedQuoteRfq(opsDb, {
      tag: TAG,
      ref: `ENQ-2026-${String(Date.now() % 9000).padStart(4, '0')}`,
      recipients: 1,
      group: 'Bearings',
    })
    owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true, initials: true },
    })
    const r = seed.replyFor(s, {
      no: `LC-${TAG}`,
      currency: 'AED',
      lines: [
        { line: 0, price: '412.00' },
        { line: 1, price: '598.00' },
      ],
    })
    const { persisted } = await seed.captureReply(
      await seed.inboundReply(opsDb, s, r.body),
      r.answer
    )
    quoteId = persisted.quotes[0]!.quoteId
    await manage.confirmQuote(quoteId, { id: owner.id, role: 'owner' })
  }, 90_000)

  afterAll(async () => {
    await (await import('../sourcing/testing/chasing-seed')).releaseSeedMailboxes(opsDb)
  })

  it('a confirm lands every mapped line; with no data each fallback is labelled', async () => {
    const rows = await current()
    expect(rows).toHaveLength(2)
    expect(rows.map((r) => r.landedUnitAed.toString())).toEqual(['455.26', '660.79'])
    const comps = rows[0]!.components.map((c) => [c.kind, c.basis, c.sourceText]).sort()
    expect(comps).toEqual([
      ['bank_charges', 'default_pct', 'Default 1%'],
      ['duty', 'default_pct', 'Default 5%'],
      ['freight', 'default_pct', 'Default 4%'],
      ['insurance', 'default_pct', 'Default 0.5%'],
    ])
    expect(rows[0]!.inputsHash).toMatch(/^[0-9a-f]{64}$/)
    expect(rows[0]!.warnings).toEqual(
      expect.arrayContaining(['missing_freight_data', 'missing_hs_code'])
    )
  })

  it('recomputing unchanged inputs writes nothing: one current row per line', async () => {
    const before = await opsDb.landedCost.count({ where: { supplierQuoteLine: { quoteId } } })
    expect((await landed.computeLandedForQuote(quoteId)).written).toBe(0)
    expect(await opsDb.landedCost.count({ where: { supplierQuoteLine: { quoteId } } })).toBe(before)
  })

  it('an override records who and why, survives a recompute, and clearing it restores the default', async () => {
    const [row] = await current()
    await landed.overrideLandedComponent(
      {
        landedCostId: row!.id,
        kind: 'freight',
        amountAed: '30.00',
        reason: 'forwarder quote by phone',
      },
      owner
    )
    let [now] = await current()
    const f = now!.components.find((c) => c.kind === 'freight')!
    expect([f.basis, f.amountAed.toString(), f.overriddenById, f.overrideReason]).toEqual([
      'override',
      '30',
      owner.id,
      'forwarder quote by phone',
    ])
    expect(f.sourceText).toBe(`Override · ${owner.initials} · forwarder quote by phone`)
    expect(f.overriddenAt).not.toBeNull()
    expect(now!.landedUnitAed.toString()).toBe('468.78')
    const ev = await opsDb.activityEvent.findFirst({
      where: { subjectId: row!.enquiryLineId, field: 'landed.freight' },
      orderBy: { at: 'desc' },
    })
    expect(ev).toMatchObject({ before: '16.48', after: '30.00', actorKind: 'user' })

    expect((await landed.computeLandedForQuote(quoteId)).written).toBe(0)
    await expect(
      landed.overrideLandedComponent(
        { landedCostId: row!.id, kind: 'duty', amountAed: '1', reason: 'old' },
        owner
      )
    ).rejects.toThrow('changed since you opened it')

    await landed.clearLandedOverride({ landedCostId: now!.id, kind: 'freight' }, owner)
    ;[now] = await current()
    expect(now!.components.find((c) => c.kind === 'freight')!.basis).toBe('default_pct')
    expect(now!.landedUnitAed.toString()).toBe('455.26')
  })

  it('a reason is required', async () => {
    const [row] = await current()
    await expect(
      landed.overrideLandedComponent(
        { landedCostId: row!.id, kind: 'freight', amountAed: '1', reason: ' ' },
        owner
      )
    ).rejects.toThrow('Say why')
  })

  it('an HS code turns duty into data on every quote of the enquiry', async () => {
    const [row] = await current()
    const code = `9${String(Date.now() % 1000).padStart(3, '0')}.10`
    await landed.setLineHsCode({ enquiryLineId: row!.enquiryLineId, code, dutyPct: '0' }, owner)
    const [now] = await current()
    const d = now!.components.find((c) => c.kind === 'duty')!
    expect([d.basis, d.sourceText]).toEqual(['data', `HS ${code}, 0% GCC tariff`])
    expect(now!.landedUnitAed.toString()).toBe('434.66')
    await opsDb.hsCode.delete({ where: { code } })
  })
})
