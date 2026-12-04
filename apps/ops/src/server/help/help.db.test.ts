import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import {
  buildQueueWorld,
  cleanQueue,
  localDatabaseUrl,
  type QueueWorld,
} from '../mail-send/testing/fixture'

/**
 * Help on the local database (S35-T04, board 227): help search ranks the seeded how-tos; a how-to question is
 * answered from its article with no model call; a data question becomes one typed query (`rfq_coverage`, model
 * mocked) and code writes the reason from the records; paused, Ask says so. Message to the Helper: a task, a
 * notification and one email to the Helper's own address. Neutral fixtures only. Skips without a local DB.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
vi.mock('@sentry/nextjs', () => ({ captureException: () => undefined, withScope: () => undefined }))
vi.mock('../../inngest/emit-batch', () => ({ emitEvents: async () => undefined }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidateTag: () => undefined,
}))

const { askHelp } = await import('./ask')
const { searchHelp } = await import('./search')
const { helpContact, messageHelper } = await import('./message-helper')
const { runTypedQuery, answerFor } = await import('../search/typed-queries')

process.env.NEXT_PUBLIC_OPS_BASE_URL ??= 'http://localhost:3150'
const TAG = `s35help${Date.now()}`
const N = String(Date.now()).slice(-6)

describe.skipIf(!DB_URL)('help · local database', () => {
  let world: QueueWorld
  const ids = {
    enquiry: '',
    trades: [] as string[],
    companies: [] as string[],
    rfqs: [] as string[],
    tasks: [] as string[],
  }
  const enquiryRef = `ENQ-2099-${N}`
  const owner = () => ({ id: world.ownerId, role: 'owner', canSeeMargins: true }) as never

  beforeAll(async () => {
    world = await buildQueueWorld(opsDb, TAG)
    const [valves, instruments] = await Promise.all(
      ['Valves', 'Instruments'].map((n) =>
        opsDb.trade.create({
          data: { name: `${n} ${TAG}`, slug: `${n.toLowerCase()}-${TAG}` },
          select: { id: true },
        })
      )
    )
    ids.trades = [valves!.id, instruments!.id]
    const [a, b] = await Promise.all(
      ['Alpha', 'Beta'].map((n) =>
        opsDb.company.create({
          data: { name: `${n} Supply ${TAG}`, isSupplier: true },
          select: { id: true },
        })
      )
    )
    ids.companies = [a!.id, b!.id]
    const e = await opsDb.enquiry.create({
      data: {
        ref: enquiryRef,
        title: 'Coverage fixture',
        receivedVia: 'email',
        receivedAt: new Date(),
      },
      select: { id: true },
    })
    ids.enquiry = e.id
    const gv = await opsDb.tradeGroup.create({
      data: { enquiryId: e.id, name: 'Valves', tradeId: valves!.id, position: 0 },
      select: { id: true },
    })
    const gi = await opsDb.tradeGroup.create({
      data: { enquiryId: e.id, name: 'Instruments', tradeId: instruments!.id, position: 1 },
      select: { id: true },
    })
    const l1 = await opsDb.enquiryLine.create({
      data: {
        enquiryId: e.id,
        no: 1,
        description: 'Ball valve 2 in',
        qty: new Prisma.Decimal(2),
        uom: 'EA',
        tradeGroupId: gv.id,
      },
      select: { id: true },
    })
    const l12 = await opsDb.enquiryLine.create({
      data: {
        enquiryId: e.id,
        no: 12,
        description: 'Level gauge',
        qty: new Prisma.Decimal(1),
        uom: 'EA',
        tradeGroupId: gi.id,
      },
      select: { id: true },
    })
    const rfq = async (n: number, group: string, line: string, supplier: string) => {
      const r = await opsDb.supplierRfq.create({
        data: {
          ref: `IH-RFQ-9912-P${N}${n}`,
          enquiryId: e.id,
          tradeGroupId: group,
          status: 'sent',
        },
        select: { id: true, ref: true },
      })
      ids.rfqs.push(r.id)
      await opsDb.supplierRfqLine.create({
        data: { rfqId: r.id, lineId: line, position: 1, qtyAsked: new Prisma.Decimal(1) },
      })
      await opsDb.supplierRfqRecipient.create({
        data: { rfqId: r.id, supplierId: supplier, status: 'sent', sentAt: new Date() },
      })
      return r
    }
    await rfq(1, gv.id, l1.id, a!.id)
    await rfq(2, gi.id, l12.id, b!.id)
  })

  afterAll(async () => {
    const su = new PrismaClient({ datasourceUrl: SUPER })
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      const run = (sql: string, ...v: unknown[]) => t.$executeRawUnsafe(sql, ...v)
      for (const id of ids.rfqs) {
        await run(`DELETE FROM ops.supplier_rfq_line WHERE "rfqId" = $1::uuid`, id)
        await run(`DELETE FROM ops.supplier_rfq_recipient WHERE "rfqId" = $1::uuid`, id)
        await run(`DELETE FROM ops.supplier_rfq WHERE id = $1::uuid`, id)
      }
      if (ids.enquiry) {
        await run(`DELETE FROM ops.enquiry_line WHERE "enquiryId" = $1::uuid`, ids.enquiry)
        await run(`DELETE FROM ops.trade_group WHERE "enquiryId" = $1::uuid`, ids.enquiry)
        await run(`DELETE FROM ops.activity_event WHERE "enquiryId" = $1::uuid`, ids.enquiry)
        await run(`DELETE FROM ops.enquiry WHERE id = $1::uuid`, ids.enquiry)
      }
      for (const id of ids.companies) await run(`DELETE FROM ops.company WHERE id = $1::uuid`, id)
      for (const id of ids.trades) await run(`DELETE FROM ops.trade WHERE id = $1::uuid`, id)
      for (const id of ids.tasks) {
        await run(`DELETE FROM ops.notification WHERE "dedupeKey" = $1`, `help_request:${id}`)
        await run(
          `DELETE FROM ops.outbound_email WHERE "idempotencyKey" = $1`,
          `help_request:${id}`
        )
        await run(
          `DELETE FROM ops.activity_event WHERE "subjectType" = 'task' AND "subjectId" = $1::uuid`,
          id
        )
        await run(`DELETE FROM ops.task WHERE id = $1::uuid`, id)
      }
    })
    await su.$disconnect()
    await cleanQueue(opsDb, TAG)
    await opsDb.$disconnect()
  })

  it('help search ranks the matching how-to first, with a snippet', async () => {
    const hits = await searchHelp('connect mailbox')
    expect(hits[0]?.slug).toBe('connect-a-mailbox')
    expect(hits[0]?.snippet).toMatch(/\*\*/)
  })

  it('a how-to question is answered from its article, with no model call', async () => {
    const call = vi.fn()
    const a = await askHelp('How do I cancel a quotation I already sent?', owner(), { call })
    expect(a).toMatchObject({ kind: 'article', slug: 'cancel-a-quotation-you-already-sent' })
    expect(a.kind === 'article' && a.answer).toMatch(/^Open the quotation and choose Withdraw\./)
    expect(call).not.toHaveBeenCalled()
  })

  it('paused: Ask says so and does not call the model', async () => {
    const call = vi.fn()
    const a = await askHelp(`why didn't Alpha get line 12 on ${enquiryRef}`, owner(), {
      call,
      paused: async () => true,
      search: async () => [],
    })
    expect(a).toEqual({ kind: 'none', note: 'The Assistant is paused.' })
    expect(call).not.toHaveBeenCalled()
  })

  it('a data question runs one typed query and code writes the reason', async () => {
    const a = await askHelp(`why didn't Alpha get line 12 on ${enquiryRef}`, owner(), {
      paused: async () => false,
      search: async () => [],
      call: async () =>
        ({
          ok: true,
          value: {
            query: {
              type: 'rfq_coverage',
              enquiryRef,
              supplier: `Alpha Supply ${TAG}`,
              lineNo: 12,
            },
          },
        }) as never,
    })
    expect(a.kind).toBe('data')
    if (a.kind !== 'data') return
    expect(a.queryText).toBe(
      `RFQ coverage · enquiry = ${enquiryRef} · supplier = Alpha Supply ${TAG} · line 12`
    )
    expect(a.answer).toBe(
      `Alpha Supply ${TAG} did get the valves RFQ, IH-RFQ-9912-P${N}1, but not line 12. Line 12 is Level gauge (Instruments), and Alpha Supply ${TAG} has never quoted instruments ${TAG.toLowerCase()} in 1 RFQ, so it went to Beta Supply ${TAG} only.`
    )
    expect(a.sources.map((s) => s.href)).toContain(`/enquiries/${enquiryRef}/suppliers`)
  })

  it('rfq_coverage without a supplier lists the groups', async () => {
    const q = { type: 'rfq_coverage', enquiryRef, supplier: null, lineNo: null } as const
    const r = await runTypedQuery(q, owner())
    expect(answerFor(q, r)).toBe(
      `${enquiryRef} has 2 trade groups. Valves: IH-RFQ-9912-P${N}1 to Alpha Supply ${TAG}; Instruments: IH-RFQ-9912-P${N}2 to Beta Supply ${TAG}.`
    )
  })

  it('message to the Helper: a task, a notification and an email to their own address only', async () => {
    const helper = (await helpContact())!
    const r = await messageHelper(
      {
        text: 'The compare page shows the wrong currency.',
        pageUrl: `/enquiries/${enquiryRef}/compare`,
        recordRef: enquiryRef,
      },
      { id: world.ownerId, name: 'Owner Example' }
    )
    ids.tasks.push(r.taskId)
    const task = await opsDb.task.findUniqueOrThrow({ where: { id: r.taskId } })
    expect(task).toMatchObject({ kind: 'help_request', assigneeId: helper.id })
    expect(task.title).toBe('Help request from Owner: The compare page shows the wrong currency.')
    expect(task.notes).toContain(`Page: /enquiries/${enquiryRef}/compare`)
    expect(
      await opsDb.notification.count({
        where: { userId: helper.id, dedupeKey: `help_request:${r.taskId}` },
      })
    ).toBe(1)
    const mail = await opsDb.outboundEmail.findUniqueOrThrow({
      where: { idempotencyKey: `help_request:${r.taskId}` },
    })
    expect(mail.toAddresses).toEqual([helper.email])
    expect(JSON.stringify(mail.toAddresses)).not.toMatch(/sales|purchase/)
  })
})
