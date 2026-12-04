import { addWorkingDays, DEFAULT_COUNTRY_WEEKENDS, wallTime } from '@indus/ops-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Tenders on the local database (S32-T01): flagging creates the tender, its plan rows and an activity row and
 * is refused twice; unflagging is the Owner's and only before submission; the tender_plan log row is written
 * when the planned dates change and not otherwise; a moved reply-by proposes one deadline change per sent RFQ;
 * the watch notifies once per late step and marks a tender whose closing passed unsubmitted as missed.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
  revalidatePath: () => undefined,
}))
vi.mock('../../inngest/emit-batch', () => ({ emitEvents: async () => 0 }))

const flag = await import('./flag')
const plan = await import('./plan')
const watch = await import('./watch')

const pad = (n: number) => String(n).padStart(2, '0')
const wallIn = (d: Date) => {
  const w = wallTime(d, 'Asia/Dubai')
  return `${w.year}-${pad(w.month)}-${pad(w.day)}T12:00`
}
/** A working day `n` working days from today, as a Dubai wall time at noon. */
const workingDayAhead = (n: number) => {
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

describe.skipIf(!DB_URL)('tenders · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const stamp = String(Date.now()).slice(-6)
  const owner = { id: '', role: 'owner' as const }
  const helper = { id: '', role: 'helper' as const }
  const ids = {
    client: '',
    supplier: '',
    contact: '',
    enquiry: '',
    enquiry2: '',
    rfq: '',
    group: '',
  }

  const fields = (over: Record<string, unknown> = {}) =>
    flag.tenderFields.parse({
      tenderRef: `TND/TEST/${stamp}`,
      submissionMethod: 'portal',
      closingAt: workingDayAhead(8),
      buyerTimezone: 'Asia/Dubai',
      bidValidityDays: 90,
      ...over,
    })

  const tx = <T>(
    fn: Parameters<typeof opsDb.$transaction>[0] extends (t: infer X) => unknown
      ? (t: X) => Promise<T>
      : never
  ) => opsDb.$transaction(fn as never) as Promise<T>

  beforeAll(async () => {
    owner.id = (
      await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    ).id
    const h = await opsDb.user.findFirst({ where: { role: 'helper' } })
    helper.id = h?.id ?? owner.id
    ids.client = (
      await opsDb.company.create({
        data: { name: `Sample Buyer Co ${stamp}`, isClient: true },
        select: { id: true },
      })
    ).id
    ids.supplier = (
      await opsDb.company.create({
        data: { name: `Example Valve Co ${stamp}`, isSupplier: true, country: 'AE' },
        select: { id: true },
      })
    ).id
    ids.contact = (
      await opsDb.contact.create({
        data: {
          companyId: ids.supplier,
          name: 'A Contact',
          phone: '+971 4 000 0000',
          email: `t${stamp}@supplier.example.test`,
        },
        select: { id: true },
      })
    ).id
    const mk = async (n: number) =>
      (
        await opsDb.enquiry.create({
          data: {
            ref: `ENQ-2094-${stamp}${n}`,
            title: `Tender fixture ${n}`,
            clientId: ids.client,
            receivedVia: 'email',
            receivedAt: new Date(),
            stage: 'sourcing',
          },
          select: { id: true },
        })
      ).id
    ids.enquiry = await mk(1)
    ids.enquiry2 = await mk(2)
    ids.group = (
      await opsDb.tradeGroup.create({
        data: { enquiryId: ids.enquiry, name: 'Seal kits' },
        select: { id: true },
      })
    ).id
    const yesterday = new Date(Date.now() - 86_400_000)
    ids.rfq = (
      await opsDb.supplierRfq.create({
        data: {
          ref: `IH-RFQ-9913-P${stamp}`,
          enquiryId: ids.enquiry,
          tradeGroupId: ids.group,
          status: 'sent',
          replyBy: new Date(`${yesterday.toISOString().slice(0, 10)}T00:00:00Z`),
          recipients: {
            create: {
              supplierId: ids.supplier,
              contactId: ids.contact,
              status: 'sent',
              sentAt: new Date(Date.now() - 5 * 86_400_000),
            },
          },
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      const e = [ids.enquiry, ids.enquiry2]
      await t.$executeRawUnsafe(
        `DELETE FROM ops.notification WHERE "enquiryId" = ANY($1::uuid[])`,
        e
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "enquiryId" = ANY($1::uuid[])`,
        e
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.assistant_action WHERE "enquiryId" = ANY($1::uuid[])`,
        e
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.rfq_change WHERE "rfqId" = $1::uuid`, ids.rfq)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.supplier_rfq_recipient WHERE "rfqId" = $1::uuid`,
        ids.rfq
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.supplier_rfq WHERE id = $1::uuid`, ids.rfq)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.trade_group WHERE "enquiryId" = ANY($1::uuid[])`,
        e
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.task WHERE "enquiryId" = ANY($1::uuid[])`, e)
      await t.$executeRawUnsafe(`DELETE FROM ops.tender WHERE "enquiryId" = ANY($1::uuid[])`, e)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.search_document WHERE "recordId" = ANY($1::uuid[])`,
        e
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.enquiry WHERE id = ANY($1::uuid[])`, e)
      await t.$executeRawUnsafe(`DELETE FROM ops.contact WHERE id = $1::uuid`, ids.contact)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.search_document WHERE "recordId" = ANY($1::uuid[])`,
        [ids.client, ids.supplier, ids.contact]
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.company WHERE id = ANY($1::uuid[])`, [
        ids.client,
        ids.supplier,
      ])
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  it('flags: tender, plan rows, activity; a second flag is refused', async () => {
    const r = await tx((t) =>
      flag.flagTender(t, ids.enquiry, fields(), owner, { now: new Date(), paused: false })
    )
    expect(r.plan.steps).toHaveLength(6) // no TQ deadline
    expect(await opsDb.tenderPlanStep.count({ where: { tenderId: r.tenderId } })).toBe(6)
    expect((await opsDb.enquiry.findUniqueOrThrow({ where: { id: ids.enquiry } })).isTender).toBe(
      true
    )
    expect(r.audit[0]).toMatchObject({ field: 'isTender', after: true })
    const t = await opsDb.tender.findUniqueOrThrow({ where: { id: r.tenderId } })
    expect(t.buyerCompanyId).toBe(ids.client)
    expect(t.planBasisHash).toBeTruthy()
    expect(
      await opsDb.assistantAction.count({
        where: { enquiryId: ids.enquiry, actionKey: 'tender_plan' },
      })
    ).toBe(1)
    await expect(
      tx((x) =>
        flag.flagTender(x, ids.enquiry, fields(), owner, { now: new Date(), paused: false })
      )
    ).rejects.toThrow(/tender already/)
  })

  it('the late recipient counts on reply-by and the delay names them', async () => {
    const t = await opsDb.tender.findUniqueOrThrow({ where: { enquiryId: ids.enquiry } })
    const p = await plan.loadPlan(opsDb, t.id, new Date())
    const reply = p!.steps.find((s) => s.key === 'supplier_reply_by')!
    expect(reply.lateCount).toBe(1)
    expect(reply.status).toBe('late')
    expect(p!.delay.lateRecipients[0]).toMatchObject({
      supplierId: ids.supplier,
      phone: '+971 4 000 0000',
      groupLabel: 'Seal kits',
    })
  })

  it('recompute with nothing changed writes no plan log; moved dates write one and propose reply-by', async () => {
    const t = await opsDb.tender.findUniqueOrThrow({ where: { enquiryId: ids.enquiry } })
    const count = () =>
      opsDb.assistantAction.count({ where: { enquiryId: ids.enquiry, actionKey: 'tender_plan' } })
    const before = await count()
    const same = await plan.recomputePlan(t.id, 'test')
    expect(same!.changed).toBe(false)
    expect(await count()).toBe(before)
    await expect(
      tx((x) =>
        flag.updateTenderDates(x, t.id, fields(), t.version + 5, { now: new Date(), paused: false })
      )
    ).rejects.toThrow(/changed this tender/)
    const r = await tx((x) =>
      flag.updateTenderDates(x, t.id, fields({ closingAt: workingDayAhead(10) }), t.version, {
        now: new Date(),
        paused: false,
      })
    )
    expect(r.plan.changed).toBe(true)
    expect(await count()).toBe(before + 1)
    expect(r.audit.map((a) => a.field)).toContain('tender.closingAt')
    expect(r.replyByChanges).toHaveLength(1)
    const ch = await opsDb.rfqChange.findUniqueOrThrow({
      where: { id: r.replyByChanges[0]!.changeId },
    })
    expect(ch.kind).toBe('deadline_change')
    expect(ch.causeType).toBe('tender')
    expect((ch.details as { replyBy: { after: string } }).replyBy.after).toMatch(
      /^\d{4}-\d{2}-\d{2}$/
    )
    // Paused: the plan still moves, the log row waits.
    const t2 = await opsDb.tender.findUniqueOrThrow({ where: { id: t.id } })
    const p = await tx((x) =>
      flag.updateTenderDates(x, t.id, fields({ closingAt: workingDayAhead(12) }), t2.version, {
        now: new Date(),
        paused: true,
      })
    )
    expect(p.plan.changed).toBe(true)
    expect(await count()).toBe(before + 1)
  })

  it('the watch notifies once per late step', async () => {
    const t = await opsDb.tender.findUniqueOrThrow({ where: { enquiryId: ids.enquiry } })
    await su.$executeRawUnsafe(
      `UPDATE ops.tender_plan_step SET status = 'planned' WHERE "tenderId" = $1::uuid`,
      t.id
    )
    const a = await watch.watchTender(t.id)
    expect(a!.newlyLate).toContain('supplier_reply_by')
    const b = await watch.watchTender(t.id)
    expect(b!.newlyLate).toEqual([])
    const n = await opsDb.notification.findMany({
      where: { dedupeKey: `tender-step-late:${t.id}:supplier_reply_by` },
      select: { id: true },
    })
    const owners = await opsDb.user.count({ where: { role: 'owner', status: 'active' } })
    expect(n.length).toBeLessThanOrEqual(owners)
    expect(n.length).toBeGreaterThan(0)
  })

  it('unflag: refused for a Helper and after submission; the Owner can before', async () => {
    const r = await tx((t) =>
      flag.flagTender(t, ids.enquiry2, fields({ tenderRef: `TND/TEST/${stamp}B` }), owner, {
        now: new Date(),
        paused: true,
      })
    )
    await expect(tx((t) => flag.unflagTender(t, ids.enquiry2, helper))).rejects.toThrow(
      /Only the Owner/
    )
    await su.$executeRawUnsafe(
      `UPDATE ops.tender SET "submittedAt" = now() WHERE id = $1::uuid`,
      r.tenderId
    )
    await expect(tx((t) => flag.unflagTender(t, ids.enquiry2, owner))).rejects.toThrow(
      /stays a tender/
    )
    await su.$executeRawUnsafe(
      `UPDATE ops.tender SET "submittedAt" = NULL WHERE id = $1::uuid`,
      r.tenderId
    )
    const audit = await tx((t) => flag.unflagTender(t, ids.enquiry2, owner))
    expect(audit[0]).toMatchObject({ field: 'isTender', after: false })
    expect((await opsDb.enquiry.findUniqueOrThrow({ where: { id: ids.enquiry2 } })).isTender).toBe(
      false
    )
  })

  it('a closing passed with nothing submitted becomes missed', async () => {
    const past = new Date(Date.now() - 2 * 3_600_000)
    const r = await tx((t) =>
      flag.flagTender(
        t,
        ids.enquiry2,
        fields({ tenderRef: `TND/TEST/${stamp}C`, closingAt: wallIn(past) }),
        owner,
        {
          now: new Date(),
          paused: true,
        }
      )
    )
    // Noon Dubai of today may still be ahead; force the closing into the past.
    await su.$executeRawUnsafe(
      `UPDATE ops.tender SET "closingAt" = $2 WHERE id = $1::uuid`,
      r.tenderId,
      past
    )
    const w = await watch.watchTender(r.tenderId)
    expect(w!.missed).toBe(true)
    const t = await opsDb.tender.findUniqueOrThrow({ where: { id: r.tenderId } })
    expect(t.status).toBe('missed')
    expect(t.missedAt).not.toBeNull()
    expect(await watch.markMissed(r.tenderId, new Date())).toBe(false)
  })
})
