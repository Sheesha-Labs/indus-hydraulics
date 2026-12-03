import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { opsDb, Prisma, PrismaClient } from '@indus/ops-db'
import { localDatabaseUrl } from '../mail-send/testing/fixture'

/**
 * Board 67 on the local database (S22-T02): logging a call writes the entry, the quotation's pipeline fields, the
 * next-touch task and the pause in one transaction; a counter-offer records the target; asks-for-changes moves the
 * enquiry to Negotiation; the board reads the timeline with Next at the end.
 */
const DB_URL = localDatabaseUrl()
const SUPER = 'postgresql://postgres:postgres@localhost:54329/ops_s04'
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

const { logFollowUp } = await import('./log')
const { getFollowUpBoard } = await import('../../data/followup')

describe.skipIf(!DB_URL)('follow-up log · local database', () => {
  const su = new PrismaClient({ datasourceUrl: SUPER })
  const n = Date.now().toString().slice(-6)
  let owner = { id: '', name: 'Owner' }
  let user: Parameters<typeof getFollowUpBoard>[1]
  let enquiry = { id: '', ref: '', stage: '' }
  let quotationId = ''

  beforeAll(async () => {
    const o = await opsDb.user.findFirstOrThrow({ where: { role: 'owner', status: 'active' } })
    owner = { id: o.id, name: o.name }
    user = {
      id: o.id,
      email: o.email,
      name: o.name,
      initials: o.initials,
      role: 'owner',
      canSeeMargins: true,
      canSendSupplierMail: true,
      canEditChaserRules: true,
    }
    const e = await opsDb.enquiry.findFirstOrThrow({
      where: { stage: 'quoted', clientId: { not: null } },
      select: { id: true, ref: true, stage: true },
    })
    enquiry = e
    quotationId = (
      await opsDb.quotation.create({
        data: {
          enquiryId: e.id,
          number: `INDUS/Q6${n}`,
          currency: 'USD',
          vatTreatment: 'export_zero_rated',
          status: 'sent',
          sentAt: new Date(Date.now() - 10 * 86_400_000),
          total: new Prisma.Decimal(120000),
          landedTotalAed: new Prisma.Decimal(367250),
          fxRateToAed: new Prisma.Decimal('3.6725'),
        },
        select: { id: true },
      })
    ).id
  })

  afterAll(async () => {
    await su.$transaction(async (t) => {
      await t.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`)
      await t.$executeRawUnsafe(`DELETE FROM ops.task WHERE "subjectId" = $1::uuid`, quotationId)
      await t.$executeRawUnsafe(
        `DELETE FROM ops.follow_up_entry WHERE "quotationId" = $1::uuid`,
        quotationId
      )
      await t.$executeRawUnsafe(
        `DELETE FROM ops.activity_event WHERE "subjectId" = $1::uuid`,
        quotationId
      )
      await t.$executeRawUnsafe(`DELETE FROM ops.quotation WHERE id = $1::uuid`, quotationId)
      await t.$executeRawUnsafe(
        `UPDATE ops.enquiry SET stage = $2::ops."EnquiryStage" WHERE id = $1::uuid`,
        enquiry.id,
        enquiry.stage
      )
    })
    await su.$disconnect()
    await opsDb.$disconnect()
  })

  const base = () => ({
    enquiryId: enquiry.id,
    quotationId,
    channel: 'call' as const,
    summary: 'Board meeting moved to 3 December; PO the week after.',
    clientStatus: 'budget_approval' as const,
    probabilityPct: null,
    expectedPoAt: '2031-12-10',
    nextTouchAt: '2031-12-04',
    nextTouchChannel: 'call' as const,
    options: { pauseReminders: true, holdPrices: null, splitQuotation: false },
    response: 'still_deciding' as const,
    targetPrice: null,
  })

  it('writes the entry, the pipeline fields, the next-touch task and the pause together', async () => {
    const out = await logFollowUp(owner, base())
    expect(out).toMatchObject({ nextTouchAt: '2031-12-04', goTo: null })
    const q = await opsDb.quotation.findUniqueOrThrow({ where: { id: quotationId } })
    expect(q.clientStatus).toBe('budget_approval')
    expect(q.probabilityPct).toBe(50)
    expect(q.nextTouchAt?.toISOString().slice(0, 10)).toBe('2031-12-04')
    expect(q.remindersPausedUntil?.toISOString().slice(0, 10)).toBe('2031-12-04')
    const tasks = await opsDb.task.findMany({
      where: { subjectId: quotationId, kind: 'follow_up', status: 'open' },
    })
    expect(tasks).toHaveLength(1)
    // A second log moves the same task rather than adding one.
    await logFollowUp(owner, {
      ...base(),
      nextTouchAt: '2031-12-08',
      options: { pauseReminders: false, holdPrices: null, splitQuotation: false },
    })
    const again = await opsDb.task.findMany({
      where: { subjectId: quotationId, kind: 'follow_up', status: 'open' },
    })
    expect(again).toHaveLength(1)
    expect(again[0]!.dueAt?.toISOString().slice(0, 10)).toBe('2031-12-08')
  })

  it('records a counter-offer target and routes changes to Negotiation', async () => {
    await expect(
      logFollowUp(owner, { ...base(), response: 'counter_offer', targetPrice: null })
    ).rejects.toThrow(/target price/)
    await logFollowUp(owner, {
      ...base(),
      response: 'counter_offer',
      targetPrice: 110000,
      clientStatus: null,
    })
    const q = await opsDb.quotation.findUniqueOrThrow({ where: { id: quotationId } })
    expect(Number(q.targetPrice)).toBe(110000)
    expect(q.clientStatus).toBe('counter_offer')
    await logFollowUp(owner, { ...base(), response: 'asks_for_changes' })
    const e = await opsDb.enquiry.findUniqueOrThrow({
      where: { id: enquiry.id },
      select: { stage: true },
    })
    expect(e.stage).toBe('negotiation')
    const lost = await logFollowUp(owner, { ...base(), response: 'lost' })
    expect(lost.goTo).toContain('close=lost')
  })

  it('reads the board with the send first and Next last', async () => {
    const board = await getFollowUpBoard(enquiry.ref, user)
    expect(board?.quotation?.number).toBe(`INDUS/Q6${n}`)
    expect(board!.items[0]!.kind).toBe('sent')
    expect(board!.items.at(-1)!.kind).toBe('next')
    expect(board!.items.filter((i) => i.kind === 'call').length).toBeGreaterThanOrEqual(4)
    expect(board!.quotation!.landedAed).toBe(367250)
    const helper = await getFollowUpBoard(enquiry.ref, {
      ...user,
      role: 'helper',
      canSeeMargins: false,
    })
    expect(helper!.quotation!.landedAed).toBeNull()
    const calls = await getFollowUpBoard(enquiry.ref, user, 'views')
    expect(calls!.items.some((i) => i.kind === 'call')).toBe(false)
  })
})
