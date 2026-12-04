import { addWorkingDays, DEFAULT_COUNTRY_WEEKENDS, wallTime } from '@indus/ops-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Tender states on the local database (S32-T06): an addendum moving closing recomputes the plan and is recorded with
 * its sentence; one changing a quantity changes the line through the line path and marks the priced schedule
 * changed; a bid bond and a portal registration are Owner tasks; inside the closing-day window a missing item
 * notifies everyone once and resolves when nothing is missing; a client PO on a submitted tender awards it.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const emitted: string[] = []
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async (e: { name: string }) => void emitted.push(e.name),
  emitEvent: async (e: { name: string }) => (emitted.push(e.name), true),
}))
vi.mock('../../inngest/emit-batch', () => ({ emitEvents: async () => 0 }))

const addenda = await import('./addenda')
const watch = await import('./watch')

const pad = (n: number) => String(n).padStart(2, '0')
const ahead = (n: number) => {
  const w = wallTime(new Date(), 'Asia/Dubai')
  const d = addWorkingDays(
    { year: w.year, month: w.month, day: w.day },
    n,
    'AE',
    [],
    DEFAULT_COUNTRY_WEEKENDS
  )
  return `${d.year}-${pad(d.month)}-${pad(d.day)}T12:00`
}

describe.skipIf(!DB_URL)('tender states · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const owner = { id: '', role: 'owner' as const }
  const ids = { buyer: '', enquiry: '', tender: '', line: '' }

  beforeAll(async () => {
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    ids.buyer = (
      await opsDb.company.create({ data: { name: `Sample Buyer Co ${stamp}`, isClient: true } })
    ).id
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2100-${stamp}1`,
          title: 'States fixture',
          clientId: ids.buyer,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'sourcing',
          lines: { create: { no: 1, description: 'Ball bearing 6316 C3', qty: '40' } },
        },
      })
    ).id
    ids.line = (await opsDb.enquiryLine.findFirstOrThrow({ where: { enquiryId: ids.enquiry } })).id
    const flag = await import('./flag')
    const r = await opsDb.$transaction((tx) =>
      flag.flagTender(
        tx,
        ids.enquiry,
        flag.tenderFields.parse({
          tenderRef: `TND/TEST/${stamp}`,
          submissionMethod: 'portal',
          closingAt: ahead(8),
          buyerTimezone: 'Asia/Dubai',
        }),
        owner,
        { now: new Date(), paused: true }
      )
    )
    ids.tender = r.tenderId
    await opsDb.bidPackItem.create({
      data: {
        tenderId: ids.tender,
        kind: 'priced_schedule',
        label: 'Priced schedule',
        status: 'missing',
        position: 0,
        documentIds: [],
      },
    })
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.notification WHERE "dedupeKey" LIKE $1`,
        `%${ids.tender}%`
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.task WHERE "enquiryId" = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.assistant_action WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.tender WHERE id = $1::uuid`, ids.tender)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.enquiry_line WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.search_document WHERE "recordId" = ANY($1::uuid[])`,
        [ids.enquiry, ids.buyer]
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = $1::uuid`, ids.buyer)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('an addendum moving closing recomputes the plan and says so', async () => {
    const before = await opsDb.tenderPlanStep.findFirstOrThrow({
      where: { tenderId: ids.tender, key: 'submission' },
    })
    const r = await addenda.recordAddendum(
      ids.tender,
      {
        receivedAt: new Date(),
        summary: 'Closing extended',
        closingMovedTo: ahead(12),
        tqDeadlineMovedTo: null,
        quantities: [],
        documentId: null,
      },
      owner
    )
    expect(r.addendumNo).toBe(1)
    expect(r.sentence).toMatch(
      /^Addendum 1 · closing moved to .+ Plan recalculated: supplier reply-by .+, submission .+\. Late flags cleared\.$/
    )
    const after = await opsDb.tenderPlanStep.findFirstOrThrow({
      where: { tenderId: ids.tender, key: 'submission' },
    })
    expect(after.plannedAt.getTime()).toBeGreaterThan(before.plannedAt.getTime())
    const add = await opsDb.tenderAddendum.findFirstOrThrow({
      where: { tenderId: ids.tender, no: 1 },
    })
    expect((add.changes as { sentence: string }).sentence).toBe(r.sentence)
  })

  it('an addendum changing a quantity goes through the line path and marks the schedule changed', async () => {
    emitted.length = 0
    const r = await addenda.recordAddendum(
      ids.tender,
      {
        receivedAt: new Date(),
        summary: 'Line 1 quantity',
        closingMovedTo: null,
        tqDeadlineMovedTo: null,
        quantities: [{ lineNo: 1, qty: '60' }],
        documentId: null,
      },
      owner
    )
    expect(r.sentence).toMatch(/line 1 from 40 to 60/)
    expect(
      (await opsDb.enquiryLine.findUniqueOrThrow({ where: { id: ids.line } })).qty.toString()
    ).toBe('60')
    expect(emitted).toContain('ops/enquiry.lines.changed')
    expect(
      (
        await opsDb.bidPackItem.findFirstOrThrow({
          where: { tenderId: ids.tender, kind: 'priced_schedule' },
        })
      ).stale
    ).toBe(true)
  })

  it('a bid bond and a portal registration are Owner tasks', async () => {
    await addenda.requireBidBond(
      ids.tender,
      { pct: '2', amount: '50000', currency: 'AED', bank: null, validDays: 120 },
      owner
    )
    await addenda.requirePortalRegistration(ids.tender, owner)
    const tasks = await opsDb.task.findMany({
      where: { enquiryId: ids.enquiry },
      orderBy: { createdAt: 'asc' },
    })
    expect(tasks.map((t) => t.kind)).toEqual(['bid_bond', 'register_portal'])
    expect(tasks[0]!.title).toMatch(/Bid bond 2% · AED 50,000 · valid 120 days/)
    expect(tasks[1]!.notes).toMatch(/Company documents/)
    expect(await opsDb.tender.findUniqueOrThrow({ where: { id: ids.tender } })).toMatchObject({
      bidBondRequired: true,
      portalRegistrationRequired: true,
    })
  })

  it('inside the closing-day window a missing item notifies everyone once, then resolves', async () => {
    const t = await opsDb.tender.findUniqueOrThrow({ where: { id: ids.tender } })
    const now = new Date(t.closingAt.getTime() - 5 * 3_600_000)
    expect(
      await watch.closingDayAlert(
        ids.tender,
        ids.enquiry,
        'x',
        t.tenderRef,
        t.closingAt,
        'preparing',
        now
      )
    ).toBe('raised')
    await watch.closingDayAlert(
      ids.tender,
      ids.enquiry,
      'x',
      t.tenderRef,
      t.closingAt,
      'preparing',
      now
    )
    const users = await opsDb.user.count({ where: { status: 'active' } })
    const open = await opsDb.notification.findMany({
      where: { dedupeKey: watch.closingKey(ids.tender), resolvedAt: null },
    })
    expect(open.length).toBeLessThanOrEqual(users)
    expect(open.every((n) => n.urgent)).toBe(true)
    expect(open[0]!.title).toMatch(/^Priced schedule still missing · closes in 5 h$/)
    await opsDb.bidPackItem.updateMany({
      where: { tenderId: ids.tender },
      data: { status: 'ready' },
    })
    expect(
      await watch.closingDayAlert(
        ids.tender,
        ids.enquiry,
        'x',
        t.tenderRef,
        t.closingAt,
        'preparing',
        now
      )
    ).toBe('resolved')
  })

  it('a client PO on a submitted tender awards it', async () => {
    await su.$executeRawUnsafe(
      `UPDATE ops.tender SET status = 'under_evaluation' WHERE id = $1::uuid`,
      ids.tender
    )
    expect(
      await opsDb.$transaction((tx) => addenda.awardFromPo(tx, ids.enquiry, 'PO-TEST-1'))
    ).toBe(true)
    expect(await opsDb.tender.findUniqueOrThrow({ where: { id: ids.tender } })).toMatchObject({
      status: 'awarded',
      awardPoRef: 'PO-TEST-1',
    })
    expect(
      await opsDb.$transaction((tx) => addenda.awardFromPo(tx, ids.enquiry, 'PO-TEST-2'))
    ).toBe(false)
  })
})
