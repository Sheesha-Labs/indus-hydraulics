import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * S16-T02 on the local database: the Compare view of four suppliers in three currencies (landed, words for empty
 * cells, scenarios, the late and short-validity chips); a person's pick keeps the history with one current row;
 * a scenario re-picks only lines without an override; Accept makes the Assistant's pick the person's.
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

const TAG = `s16c${Date.now().toString(36)}`

describe.skipIf(!DB_URL)('Compare · local database', () => {
  let w: Awaited<ReturnType<typeof import('./testing/compare-seed').seedCompareWorld>>
  let data: typeof import('../../data/compare')
  let sel: typeof import('./selection')
  let owner: { id: string; initials: string }

  beforeAll(async () => {
    await import('../assistant/actions')
    data = await import('../../data/compare')
    sel = await import('./selection')
    w = await (
      await import('./testing/compare-seed')
    ).seedCompareWorld(opsDb, {
      tag: TAG,
      ref: `ENQ-2026-${String(Date.now() % 9000).padStart(4, '0')}`,
    })
    owner = await opsDb.user.findFirstOrThrow({
      where: { role: 'owner', status: 'active' },
      select: { id: true, initials: true },
    })
  }, 90_000)

  afterAll(async () => {
    await (await import('../sourcing/testing/chasing-seed')).releaseSeedMailboxes(opsDb)
  })

  const view = () => data.getCompare(w.ref, { role: 'owner' }, 'landed_aed')

  it('lands every quote and draws the grid with words and chips', async () => {
    const c = (await view())!
    expect(c.suppliers).toHaveLength(4)
    expect(c.suppliers.map((s) => s.header.split(' · ')[1])).toEqual(['EUR', 'EUR', 'GBP', 'USD'])
    expect(c.notLanded).toBe(0)
    const r1 = c.rows[0]!
    expect(r1.cells[0]!).toMatchObject({
      kind: 'quote',
      main: 'AED 46',
      sub: 'EUR 10.40 · EXW Essen',
      lead: '8 wk',
    })
    expect(r1.cells[2]!).toMatchObject({ kind: 'word', text: '—' })
    const late = c.rows[2]!.cells[0]!
    expect(late.kind === 'quote' && late.chips.map((x) => x.label)).toEqual([
      'Validity short',
      expect.stringMatching(/^Late vs /),
    ])
    const short = c.rows[1]!.cells[0]!
    expect(short.kind === 'quote' && short.chips.map((x) => x.label)).toContain('Validity short')
    expect(c.scenarios.map((s) => s.label)).toEqual([
      'Lowest landed',
      'Fewest suppliers',
      'Fastest',
      'Assistant’s pick',
    ])
    expect(c.summary).toBe('Nothing picked yet · Recommend sources: Suggest')
    expect(
      c.rows
        .filter((r) => r.pick.accept)
        .map((r) => r.lineId)
        .sort()
    ).toEqual([...w.lineIds].sort())
  })

  it('a pick keeps the history with one current row, and is an override when it differs from the Assistant', async () => {
    const line = w.lineIds[2]!
    await sel.pickCell(
      {
        enquiryLineId: line,
        supplierQuoteLineId: w.cell['2:0']!,
        reason: 'client prefers this make',
      },
      owner
    )
    await sel.pickCell(
      { enquiryLineId: line, supplierQuoteLineId: w.cell['2:1']!, reason: 'faster' },
      owner
    )
    await sel.pickCell(
      {
        enquiryLineId: line,
        supplierQuoteLineId: w.cell['2:0']!,
        reason: 'client prefers this make',
      },
      owner
    )
    const rows = await opsDb.lineSelection.findMany({
      where: { enquiryLineId: line },
      orderBy: { selectedAt: 'asc' },
    })
    expect(rows.map((r) => r.isCurrent)).toEqual([false, false, true])
    expect(
      (await opsDb.enquiryLine.findUniqueOrThrow({ where: { id: line } })).selectedQuoteLineId
    ).toBe(w.cell['2:0'])
    const c = (await view())!
    const cell = c.rows[2]!.cells[0]!
    expect(cell.kind === 'quote' && [cell.state, cell.chips.at(-1)?.label]).toEqual([
      'override',
      'Your pick',
    ])
    expect(c.rows[2]!.pick.prefix).toBe('Assistant: ')
    await expect(
      sel.pickCell(
        { enquiryLineId: line, supplierQuoteLineId: w.cell['0:0']!, reason: 'wrong line' },
        owner
      )
    ).rejects.toThrow('not for this line')
  })

  it('a scenario re-picks only lines without an override; Accept makes the Assistant’s pick the person’s', async () => {
    const r = await sel.selectScenario({ ref: w.ref, scenario: 'lowest_landed' }, owner)
    expect(r.changed).toBe(3)
    let c = (await view())!
    expect(c.scenarios.find((s) => s.selected)?.key).toBe('lowest_landed')
    expect(c.summary).toMatch(/^Picked: Lowest landed \+ 1 override \(#\d+\) · Recommend sources: /)
    await sel.acceptPick(
      { ref: w.ref, enquiryLineId: w.lineIds[2]!, supplierQuoteLineId: w.cell['2:1']! },
      owner
    )
    const cur = await opsDb.lineSelection.findFirstOrThrow({
      where: { enquiryLineId: w.lineIds[2]!, isCurrent: true },
    })
    expect([cur.scenario, cur.selectedBy, cur.supplierQuoteLineId]).toEqual([
      'assistant_pick',
      'user',
      w.cell['2:1'],
    ])
    c = (await view())!
    const cell = c.rows[2]!.cells[1]!
    expect(cell.kind === 'quote' && cell.state).toBe('pick')
    const ev = await opsDb.activityEvent.findFirst({
      where: { subjectId: w.lineIds[2]!, field: 'selection.supplierQuoteLineId' },
      orderBy: { at: 'desc' },
    })
    expect(ev?.note).toMatch(/accepted Assistant's pick/)
  })

  it('coverage counts the lines; Accept (market moved) records who, when and why on the line', async () => {
    const c = (await view())!
    const cov = await data.getCoverage(c, w.ref)
    expect([cov.lines, cov.twoPlus, cov.one, cov.none]).toEqual([11, 4, 0, 7])
    expect(cov.bar.ok + cov.bar.warn + cov.bar.bad).toBe(100)
    const { acceptMarketLevel } = await import('./coverage')
    await acceptMarketLevel({ enquiryLineId: w.lineIds[0]!, reason: 'steel prices rose' }, owner)
    const l = await opsDb.enquiryLine.findUniqueOrThrow({ where: { id: w.lineIds[0]! } })
    expect([l.marketAcceptedById, l.marketAcceptedReason]).toEqual([owner.id, 'steel prices rose'])
    expect(l.marketAcceptedAt).not.toBeNull()
    await expect(
      acceptMarketLevel({ enquiryLineId: w.lineIds[0]!, reason: ' ' }, owner)
    ).rejects.toThrow('Say why')
  })

  it('a pick of an alternative opens one make deviation on the line; decisions print; ask client queues #7', async () => {
    const dev = await import('./deviations')
    // Line 4 (index 3): the USD supplier offers an alternative make.
    await sel.pickCell(
      {
        enquiryLineId: w.lineIds[3]!,
        supplierQuoteLineId: w.cell['3:3']!,
        reason: 'asked make not available',
      },
      owner
    )
    await sel.pickCell(
      { enquiryLineId: w.lineIds[3]!, supplierQuoteLineId: w.cell['3:3']!, reason: 'again' },
      owner
    )
    const rows = await opsDb.deviation.findMany({ where: { enquiryLineId: w.lineIds[3]! } })
    expect(rows.map((r) => [r.field, r.offered, r.status])).toEqual([
      ['make', 'Example Make AX-520', 'pending'],
    ])
    const ref = w.ref
    await dev.setDeviationStatus({ ref, id: rows[0]!.id, status: 'accepted' }, owner)
    const ln = (await opsDb.enquiryLine.findUniqueOrThrow({ where: { id: w.lineIds[3]! } })).no
    expect(await dev.renderDeviationList(w.enquiryId)).toEqual([
      expect.stringMatching(new RegExp(`^Line ${ln}: make Example Make AX-520 in place of `)),
    ])
    const d = await opsDb.deviation.findUniqueOrThrow({ where: { id: rows[0]!.id } })
    expect([d.decidedById, d.decidedAt !== null]).toEqual([owner.id, true])
    const r = await dev.askClientAboutDeviations({ ref, ids: [rows[0]!.id] }, owner)
    expect(r.queued).toBe(true)
    expect((await opsDb.deviation.findUniqueOrThrow({ where: { id: rows[0]!.id } })).status).toBe(
      'ask_client'
    )
    await expect(
      dev.setDeviationStatus({ ref: 'ENQ-2000-0001', id: rows[0]!.id, status: 'excluded' }, owner)
    ).rejects.toThrow('not on this enquiry')
  })

  it('board 169: a line every supplier regretted, with research finding nothing, has a way out', async () => {
    const seed = await import('./testing/compare-seed')
    const ns = await seed.seedNoSourceLine(opsDb, w)
    const lines = await import('../../data/lines')
    const v = (await lines.getLines(w.ref, null))!
    expect(v.rows.find((r) => r.no === ns.no)?.chip).toEqual({
      label: 'No source found',
      tone: 'bad',
    })
    expect(v.panel).toMatchObject({ no: ns.no, asked: 2, quoted: 0 })
    expect(v.summary).toMatch(/needs you$/)
    const { applyNoSourceWayOut } = await import('../enquiry/no-source')
    await expect(
      applyNoSourceWayOut(
        { ref: w.ref, lineId: ns.lineId, option: 'not_quoted', reason: 'x' },
        { id: owner.id, role: 'helper' }
      )
    ).rejects.toThrow('Owner')
    await applyNoSourceWayOut(
      { ref: w.ref, lineId: ns.lineId, option: 'not_quoted', reason: 'no source available' },
      { id: owner.id, role: 'owner' }
    )
    const l = await opsDb.enquiryLine.findUniqueOrThrow({ where: { id: ns.lineId } })
    expect([l.status, l.notQuotedReason]).toEqual(['not_quoted', 'no source available'])
    const after = (await lines.getLines(w.ref, null))!
    expect(after.rows.find((r) => r.no === ns.no)?.chip.label).toBe('Not quoted')
    const ev = await opsDb.activityEvent.findMany({
      where: { subjectId: ns.lineId },
      orderBy: { at: 'asc' },
    })
    expect(ev.map((e) => e.after)).toEqual(expect.arrayContaining(['no_source', 'not_quoted']))
  })

  it('board 152: a lesson on a supplier shows as a cell chip and a card', async () => {
    await opsDb.lesson.create({
      data: {
        scope: 'supplier',
        companyId: w.supplierIds[0]!,
        text: 'trims came three weeks late last time',
        savedById: owner.id,
      },
    })
    const c = (await view())!
    const cell = c.rows[0]!.cells[0]!
    expect(cell.kind === 'quote' && cell.chips.map((x) => x.label)).toContain('Lesson')
    expect(c.lessons[0]).toMatchObject({
      text: '“trims came three weeks late last time”',
      saved: expect.stringMatching(/^Saved .* by /),
    })
  })

  it('board 153: a pick whose quote was revised shows the banner; Keep v2 picks the revised line', async () => {
    await sel.pickCell(
      { enquiryLineId: w.lineIds[0]!, supplierQuoteLineId: w.cell['0:1']!, reason: 'faster' },
      owner
    )
    const v1 = w.quoteIds[1]!
    const base = await opsDb.supplierQuote.findUniqueOrThrow({ where: { id: v1 } })
    const v2 = await opsDb.supplierQuote.create({
      data: {
        enquiryId: base.enquiryId,
        rfqId: base.rfqId,
        recipientId: base.recipientId,
        supplierId: base.supplierId,
        status: 'confirmed',
        currency: base.currency,
        incoterm: base.incoterm,
        fxRateToAed: base.fxRateToAed,
        fxLockedAt: base.fxLockedAt,
        receivedAt: new Date(),
        version: 2,
        supersedesId: v1,
        lines: { create: [{ enquiryLineId: w.lineIds[0]!, unitPrice: '10.90', leadTimeDays: 42 }] },
      },
      select: { id: true, lines: { select: { id: true } } },
    })
    await opsDb.supplierQuote.update({ where: { id: v1 }, data: { status: 'superseded' } })
    await opsDb.lineSelection.updateMany({
      where: { enquiryLineId: w.lineIds[0]!, isCurrent: true },
      data: { sourceSupersededAt: new Date() },
    })
    const c = (await view())!
    expect(c.states.map((x) => x.key)).toContain(`superseded-${w.lineIds[0]}`)
    await sel.keepRevised({ ref: w.ref, enquiryLineId: w.lineIds[0]! }, owner)
    const cur = await opsDb.lineSelection.findFirstOrThrow({
      where: { enquiryLineId: w.lineIds[0]!, isCurrent: true },
    })
    expect([cur.supplierQuoteLineId, cur.reason]).toEqual([
      v2.lines[0]!.id,
      'Kept the revised quote (v2)',
    ])
  })
})
