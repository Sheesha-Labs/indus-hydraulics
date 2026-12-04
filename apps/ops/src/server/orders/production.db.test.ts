import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 41 on the local database (S25-T01): the buffer is the latest ready date (client date less transit) less the
 * PO's ready date; the supplier's sentence is read in code and a slip over 3 days puts a decision on the Owner's
 * list; two unanswered chases make one call task; the Tuesday job asks POs with no news.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
const requests: Array<{ actionKey: string; subjectId: string; sourceVersion: string | number }> = []
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit', () => ({
  emitEventOrThrow: async () => undefined,
  emitEvent: async () => true,
}))
vi.mock('../assistant/request', () => ({
  requestAction: async (r: {
    actionKey: string
    subjectId: string
    sourceVersion: string | number
  }) => {
    requests.push(r)
    return 'id'
  },
}))

const prod = await import('./production')

describe.skipIf(!DB_URL)('production chasing · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const ids = { enquiry: '', order: '', po: '', ref: `SO-4${stamp}` }
  let owner = { id: '' }

  beforeAll(async () => {
    owner = {
      id: (await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })).id,
    }
    const client = await opsDb.company.findFirstOrThrow({
      where: { isClient: true },
      select: { id: true },
    })
    const supplier = await opsDb.company.findFirstOrThrow({
      where: { isClient: false },
      select: { id: true },
    })
    ids.enquiry = (
      await opsDb.enquiry.create({
        data: {
          ref: `ENQ-2098-8${stamp}`,
          title: 'Chasing fixture',
          clientId: client.id,
          receivedVia: 'email',
          receivedAt: new Date(),
          stage: 'won',
        },
        select: { id: true },
      })
    ).id
    ids.order = (
      await opsDb.order.create({
        data: {
          ref: ids.ref,
          enquiryId: ids.enquiry,
          clientId: client.id,
          clientPoNumber: 'PO-CHASE',
          currency: 'USD',
          orderValue: new Prisma.Decimal('9000'),
          total: new Prisma.Decimal('9000'),
          stage: 'production',
          requiredDeliveryDate: new Date('2026-12-14T00:00:00Z'),
          plannedFreightDays: 15,
        },
        select: { id: true },
      })
    ).id
    ids.po = (
      await opsDb.supplierPo.create({
        data: {
          orderId: ids.order,
          supplierId: supplier.id,
          number: `INDUS/PO8${stamp}`,
          status: 'acknowledged',
          currency: 'EUR',
          total: new Prisma.Decimal('7000'),
          holdUntilClientAdvance: false,
          acknowledgedAt: new Date('2026-11-01T00:00:00Z'),
          readyDatePromised: new Date('2026-11-09T00:00:00Z'),
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      for (const sql of [
        `DELETE FROM ops.supplier_chase_event WHERE "supplierPoId" = $1::uuid`,
        `DELETE FROM ops.task WHERE "subjectId" = $1::uuid`,
        `DELETE FROM ops.supplier_po WHERE id = $1::uuid`,
      ])
        await t.$executeRawUnsafe(sql, ids.po)
      await t.$executeRawUnsafe(`DELETE FROM ops."order" WHERE id = $1::uuid`, ids.order)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`,
        ids.enquiry
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('reads the buffer against the latest ready date', async () => {
    const v = (await prod.chasingView(ids.ref))!
    expect(v.latestReady).toBe('2026-11-29')
    expect(v.pos[0]).toMatchObject({
      promised: '2026-11-09',
      current: '2026-11-09',
      buffer: 20,
      risk: 'on_track',
    })
  })

  it('a 16-day slip from the supplier’s sentence puts a decision on the Owner’s list', async () => {
    await expect(
      prod.recordReadyDate(owner, { poId: ids.po, text: 'ready 03/04' })
    ).rejects.toThrow(/could be 3 4 or 4 3/)
    const r = await prod.recordReadyDate(owner, {
      poId: ids.po,
      text: 'castings delayed, now ready 25 Nov 2026',
    })
    expect(r).toEqual({ date: '2026-11-25', slip: 16, asked: true })
    const v = (await prod.chasingView(ids.ref))!
    expect(v.pos[0]).toMatchObject({
      current: '2026-11-25',
      buffer: 4,
      bufferAtPo: 20,
      risk: 'at_risk',
    })
    const task = await opsDb.task.findFirstOrThrow({
      where: { subjectId: ids.po },
      select: { title: true, assigneeId: true },
    })
    expect(task.title).toMatch(/to 2026-11-25 \(\+16 d\)\. Buffer now 4 days$/)
    expect(task.assigneeId).toBe(owner.id)
  })

  it('two unanswered chases make one call task; the weekly job asks a PO with no news', async () => {
    await opsDb.supplierChaseEvent.createMany({
      data: [
        { supplierPoId: ids.po, at: new Date(Date.now() + 1000), kind: 'chase_sent' },
        { supplierPoId: ids.po, at: new Date(Date.now() + 2000), kind: 'chase_sent' },
      ],
    })
    const escalated = await opsDb.$transaction((tx) => prod.escalateIfUnanswered(tx, ids.po, 2))
    expect(escalated).toBe(true)
    expect(await opsDb.task.count({ where: { subjectId: ids.po, kind: 'call' } })).toBe(1)
    expect(await opsDb.$transaction((tx) => prod.escalateIfUnanswered(tx, ids.po, 2))).toBe(false)
    requests.length = 0
    await opsDb.supplierChaseEvent
      .deleteMany({
        where: { supplierPoId: ids.po, kind: { in: ['new_ready_date', 'status_reply'] } },
      })
      .catch(() => undefined)
    await prod.requestStatusAsks(new Date('2027-01-05T05:00:00Z'))
    expect(
      requests.some((x) => x.actionKey === 'production_chasing' && x.subjectId === ids.po)
    ).toBe(true)
  })
})
